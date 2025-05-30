import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import Artifact from "../models/artifact.model";
import TestRun from "../models/testrun.model";
import { addMemory, searchMemories, addChatMessage } from '../services/agentMemory.service';
import OpenAI from 'openai';
import { runBrowserUseTask, getBrowserUseTaskStatus, stopBrowserUseTask, pauseBrowserUseTask, resumeBrowserUseTask } from "../services/browseruse.service";
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

// Create a new test
export const createTest = async (req: Request, res: Response) => {
  try {
    const { name, description, project, persona } = req.body;
    if (!name || !project || !persona) {
      return res.status(400).json({ error: "Test name, project, and persona are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Check that project exists
    const projectDoc = await Project.findById(project);
    if (!projectDoc) {
      return res.status(404).json({ error: "Project not found" });
    }
    // Check that persona exists
    const personaDoc = await Persona.findById(persona);
    if (!personaDoc) {
      return res.status(404).json({ error: "Persona not found" });
    }
    // No ownership checks
    const test = await Test.create({
      name,
      description,
      project,
      persona,
      createdBy: req.user._id,
    });
    res.status(201).json(test);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Core function to start a Browser Use test and handle background polling
export async function runBrowserUseTestCore({ testId, userId }: { testId: string, userId: string }) {
    // Fetch test, project, persona
    const test = await Test.findById(testId);
  if (!test) throw new Error("Test not found");
    const project = await Project.findById(test.project);
  if (!project) throw new Error("Project not found");
    const persona = await Persona.findById(test.persona);
  if (!persona) throw new Error("Persona not found");

  // Build task string
  let personaDesc = `${persona.name}`;
  if (persona.traits) personaDesc += ` (${JSON.stringify(persona.traits)})`;
  if (persona.goals && persona.goals.length) personaDesc += `. Goals: ${persona.goals.join(", ")}`;
  if (persona.frustrations && persona.frustrations.length) personaDesc += `. Frustrations: ${persona.frustrations.join(", ")}`;
  if (persona.background) personaDesc += `. Background: ${persona.background}`;
  if (persona.gender) personaDesc += `. Gender: ${persona.gender}`;
  if (persona.preferredDevices && persona.preferredDevices.length) personaDesc += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;

  let loginStep = "";
  if (project.testCredentials && Object.keys(project.testCredentials).length) {
    loginStep = "Log in with the following credentials: " +
      Object.entries(project.testCredentials).map(([k, v]) => `${k}: ${v}`).join(", ") + ".";
  }

  const task = `
You are now the persona: ${personaDesc}

Your task is to visit the following website:
${project.url}

${loginStep ? loginStep + '\n' : ''}${test.description ? `Perform the following usability test: ${test.description}.` : "Perform the usability test as described."}

As you perform this test, you must fully embody the persona.

Narrate your thoughts, feelings, reactions, and reasoning at every step, as if you are truly this person.
Be expressive and detailed, sharing your experience, challenges, surprises, and any emotions you encounter.

If login credentials are provided, use them to log in.

Focus on describing the experience from the persona's perspective, including what you notice, what you find easy or difficult, and how you feel about each part of the process.

At the end, provide a detailed summary of what happened in the test, written in the first person as the persona, so a human can understand exactly what you went through.
`;

  // Compose a robust system message for overrideSystemMessage
  const overrideSystemMessage = `
You are to fully embody the assigned persona for this usability test.
Never break character.
Always think, act, and speak as the persona, using their background, goals, frustrations, and preferences to guide your actions and narration.
Be highly expressive and detailed, describing your thoughts, feelings, and reasoning at every step.
If login credentials are provided, use them.
Your responses should always reflect the persona's perspective and experience, including emotions, challenges, and surprises.
At the end, provide a detailed summary of the experience in the first person as the persona.
`;

  // Start Browser Use task
  let browserUseTask;
  try {
    browserUseTask = await runBrowserUseTask({ task, overrideSystemMessage });
  } catch (err) {
    throw new Error("Failed to start Browser Use task: " + (err as Error).message);
  }
  const browserUseTaskId = browserUseTask.id;
  if (!browserUseTaskId) {
    throw new Error("No task ID returned from Browser Use");
  }

  // Fetch Browser Use task status (lightweight)
  let browserUseStatus = 'unknown';
  try {
    const statusData = await getBrowserUseTaskStatus(browserUseTaskId ?? '');
    if (statusData && statusData.status) {
      browserUseStatus = statusData.status;
    }
  } catch (err) {
    browserUseStatus = 'unknown';
  }

  // Create TestRun with status 'pending' or 'running' and browserUseTaskId
  const testRun = await TestRun.create({
    test: test._id,
    persona: persona._id,
    status: browserUseStatus === 'finished' ? 'succeeded' : 'running',
    artifacts: [],
    createdBy: userId,
    startedAt: new Date(),
    browserUseTaskId,
    browserUseStatus,
    browserUseCreatedAt: new Date(),
  });

  // Add context memory immediately
    await addMemory({
    testId: test && test._id ? String(test._id) : '',
    testRunId: testRun && testRun._id ? String(testRun._id) : '',
    personaId: persona && persona._id ? String(persona._id) : '',
    text: `Test started for persona: ${persona.name}${persona.traits ? ` (${JSON.stringify(persona.traits)})` : ''}. Test description: ${test.description || "N/A"}. Project URL: ${project.url}${persona.goals ? `. Goals: ${persona.goals.join(", ")}` : ''}${persona.frustrations ? `. Frustrations: ${persona.frustrations.join(", ")}` : ''}${persona.background ? `. Background: ${persona.background}` : ''}${persona.gender ? `. Gender: ${persona.gender}` : ''}${persona.preferredDevices ? `. Preferred devices: ${persona.preferredDevices.join(", ")}` : ''}`,
    type: 'context',
      timestamp: new Date(),
    });

  // Start background polling for task completion and artifact fetching
  finalizeTestRun(testRun._id, test, project, persona);

  return testRun;
}

// HTTP controller for starting a test
export const startTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { testId } = req.body;
    if (!testId) return res.status(400).json({ error: "testId is required" });

    const testRun = await runBrowserUseTestCore({ testId, userId: req.user._id });
    return res.status(201).json({ testRun, message: 'Test started. Results will be available when the task is finished.' });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Background function to poll for task completion and fetch artifacts/output
async function finalizeTestRun(
  testRunId: string,
  test: any,
  project: any,
  persona: any
) {
  const TestRun = (await import('../models/testrun.model')).default;
  const Artifact = (await import('../models/artifact.model')).default;
  const { addMemory } = await import('../services/agentMemory.service');
  const { analyzeTestRunOutput } = await import('../services/analysis.service');
  const { getBrowserUseTask, getBrowserUseTaskScreenshots, getBrowserUseTaskMedia, getBrowserUseTaskStatus } = await import('../services/browseruse.service');

  let polling = true;
  let pollInterval = 5000; // 5 seconds
  let maxAttempts = 120; // up to 10 minutes
  let attempts = 0;
  let testRun = await TestRun.findById(testRunId);
  if (!testRun) return;

  while (polling && attempts < maxAttempts) {
    attempts++;
    let status = 'unknown';
    try {
      const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
      if (statusData && statusData.status) status = statusData.status;
      console.log(`[finalizeTestRun] Poll attempt ${attempts}: status =`, status);
    } catch (err) {
      status = 'unknown';
      console.error('[finalizeTestRun] Error fetching Browser Use status:', err);
    }
    if (status === 'finished' || status === 'stopped') {
      polling = false;
      // Fetch task details (output, steps, etc.)
      let taskDetails = null;
      try {
        taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
        console.log('[finalizeTestRun] Task details:', taskDetails);
      } catch (err) {
        taskDetails = null;
        console.error('[finalizeTestRun] Error fetching Browser Use task details:', err);
      }
      if (taskDetails) {
        testRun.browserUseLiveUrl = taskDetails.live_url || taskDetails.liveUrl || null;
        testRun.browserUseStatus = taskDetails.status || null;
        testRun.browserUseOutput = taskDetails.output || null;
        testRun.browserUseSteps = taskDetails.steps || null;
        testRun.browserUseBrowserData = taskDetails.browser_data || null;
        if (taskDetails.created_at) testRun.browserUseCreatedAt = new Date(taskDetails.created_at);
        if (taskDetails.finished_at) testRun.browserUseFinishedAt = new Date(taskDetails.finished_at);
        // Set status to succeeded/failed based on Browser Use status
        if (taskDetails.status === 'finished' || taskDetails.status === 'stopped') {
          testRun.status = 'succeeded';
          testRun.finishedAt = new Date();
        } else if (taskDetails.status === 'failed') {
          testRun.status = 'failed';
          testRun.finishedAt = new Date();
        }
        await testRun.save();
        // Add result memory if output exists
        if (taskDetails.output) {
          await addMemory({
            testId: test && test._id ? String(test._id) : '',
            testRunId: testRun && testRun._id ? String(testRun._id) : '',
            personaId: persona && persona._id ? String(persona._id) : '',
            text: typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
            type: 'result',
            timestamp: new Date(),
          });
          // Add each step as a memory (if steps exist)
          if (Array.isArray(taskDetails.steps)) {
            for (const step of taskDetails.steps) {
              const stepText = `Step ${step.step} (URL: ${step.url}):\n- Previous: ${step.evaluation_previous_goal}\n- Next: ${step.next_goal}`;
              await addMemory({
                testId: test && test._id ? String(test._id) : '',
                testRunId: testRun && testRun._id ? String(testRun._id) : '',
                personaId: persona && persona._id ? String(persona._id) : '',
                text: stepText,
                type: 'step',
                timestamp: new Date(),
              });
            }
          }
          // Analyze the output and save to testRun.analysis
          const personaContext = buildPersonaContext(persona);
          const analysis = await analyzeTestRunOutput(
            typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
            personaContext,
            persona && persona.goals ? persona.goals : [],
            Array.isArray(taskDetails.steps) ? taskDetails.steps : undefined
          );
          testRun.analysis = analysis;
          // Set status based on analysis.success if present
          if (analysis && typeof analysis.success === 'string') {
            if (analysis.success === 'yes') {
              testRun.status = 'succeeded';
              testRun.finishedAt = new Date();
            } else if (analysis.success === 'partial' || analysis.success === 'no') {
              testRun.status = 'failed';
              testRun.finishedAt = new Date();
            }
          }
          await testRun.save();
        }
      }
      // Fetch screenshots and create screenshot artifacts
      let screenshots = [];
      try {
        const screenshotsData = await getBrowserUseTaskScreenshots(testRun.browserUseTaskId ?? '');
        if (Array.isArray(screenshotsData)) {
          screenshots = screenshotsData;
        } else if (screenshotsData && Array.isArray(screenshotsData.screenshots)) {
          screenshots = screenshotsData.screenshots;
        }
        console.log('[finalizeTestRun] Screenshots:', screenshots);
      } catch (err) {
        screenshots = [];
        console.error('[finalizeTestRun] Error fetching screenshots:', err);
      }
      for (const url of screenshots) {
        try {
          const artifact = await Artifact.create({
            testRun: testRun._id,
            type: "screenshot",
            url: url ?? '',
            createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
            source: "browseruse",
          });
          testRun.artifacts.push(artifact._id);
        } catch (err) {
          console.error('[finalizeTestRun] Error creating screenshot artifact:', err);
        }
      }
      await testRun.save();
      // Fetch media (recordings) and create recording artifacts
      let media = [];
      try {
        const mediaData = await getBrowserUseTaskMedia(testRun.browserUseTaskId ?? '');
        if (Array.isArray(mediaData)) {
          media = mediaData;
        } else if (mediaData && Array.isArray(mediaData.media)) {
          media = mediaData.media;
        }
        console.log('[finalizeTestRun] Media:', media);
      } catch (err) {
        media = [];
        console.error('[finalizeTestRun] Error fetching media:', err);
      }
      for (const url of media) {
        try {
          const artifact = await Artifact.create({
            testRun: testRun._id,
            type: "recording",
            url: url ?? '',
            createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
            source: "browseruse",
          });
          testRun.artifacts.push(artifact._id);
        } catch (err) {
          console.error('[finalizeTestRun] Error creating recording artifact:', err);
        }
      }
      await testRun.save();
      // Optionally, create step artifacts from steps (if available)
      if (Array.isArray(testRun.browserUseSteps)) {
        const screenshotsArr = Array.isArray(screenshots) ? screenshots : [];
        for (let i = 0; i < testRun.browserUseSteps.length; i++) {
          const step = testRun.browserUseSteps[i];
          const screenshotUrl = screenshotsArr[i] || null;
          try {
            const artifact = await Artifact.create({
              testRun: testRun._id,
              type: "step",
              metadata: step,
              url: screenshotUrl, // Attach screenshot to step artifact
              createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
              source: "browseruse",
            });
            testRun.artifacts.push(artifact._id);
          } catch (err) {
            console.error('[finalizeTestRun] Error creating step artifact:', err);
          }
        }
        // Build stepsWithScreenshots array and store on testRun
        testRun.stepsWithScreenshots = testRun.browserUseSteps.map((step, i) => ({
          step,
          screenshot: screenshotsArr[i] || null,
        }));
        await testRun.save();
      }
      break;
    } else if (status === 'failed' || status === 'stopped') {
      polling = false;
      testRun.status = 'failed';
      testRun.finishedAt = new Date();
      await testRun.save();
      break;
    }
    // Wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
}

export const chatWithAgent = async (req: Request, res: Response) => {
  try {
    const { testId, testRunId, message } = req.body;
    if (!message || (!testId && !testRunId)) {
      return res.status(400).json({ error: "testId or testRunId and message are required." });
    }

    let test, persona, personaId, personaName, personaTraits, testDescription;
    let effectiveTestId = testId;
    if (testRunId) {
      // Chat about a specific run
      const testRun = await TestRun.findById(testRunId).populate({
        path: 'test',
        populate: { path: 'persona' }
      });
      if (!testRun) return res.status(404).json({ error: "TestRun not found" });
      // @ts-ignore
      test = testRun.test;
      if (!test || typeof test !== 'object' || !('description' in test) || !('persona' in test)) {
        return res.status(500).json({ error: "TestRun.test is not populated correctly." });
      }
      // @ts-ignore
      persona = test.persona;
      if (!persona || typeof persona !== 'object' || !('name' in persona)) {
        return res.status(500).json({ error: "TestRun.test.persona is not populated correctly." });
      }
      const personaAny = persona as any;
      personaName = typeof personaAny.name === 'string' ? personaAny.name : 'the persona';
      personaTraits = personaAny.traits ? (typeof personaAny.traits === 'string' ? personaAny.traits : JSON.stringify(personaAny.traits)) : '';
      testDescription = typeof test.description === 'string' ? test.description : '';
      personaId = personaAny._id ? personaAny._id.toString() : '';
      effectiveTestId = test._id.toString();
    } else {
      // Chat about the whole test (aggregate)
      test = await Test.findById(testId).populate('persona');
      if (!test) return res.status(404).json({ error: "Test not found" });
      persona = test.persona;
      if (!persona || typeof persona !== 'object' || !('name' in persona)) {
        return res.status(500).json({ error: "Test.persona is not populated correctly." });
      }
      const personaAny = persona as any;
      personaName = typeof personaAny.name === 'string' ? personaAny.name : 'the persona';
      personaTraits = personaAny.traits ? (typeof personaAny.traits === 'string' ? personaAny.traits : JSON.stringify(personaAny.traits)) : '';
      testDescription = typeof test.description === 'string' ? test.description : '';
      personaId = personaAny._id ? personaAny._id.toString() : '';
    }

    // Save user message
    await addChatMessage({ testId: effectiveTestId, testRunId, personaId, text: message, role: 'user' });

    // Retrieve relevant memories
    const memories = await searchMemories({
      testId: effectiveTestId,
      testRunId,
      query: message,
      topK: 5
    });

    // Build prompt
    const contextLine = testRunId
      ? `You are chatting about a specific test run.`
      : `You are chatting about the overall test, which may include multiple runs.`;

    const prompt = `
${contextLine}
You are ${personaName}${personaTraits ? ', ' + personaTraits : ''}.
You just completed the following usability test: ${testDescription}.
Here are some of your experiences during the test:\n${memories.map(m => `- ${m.text}`).join('\n')}
The user asks: "${message}"
Answer as the persona, referencing your experience.
    `;

    // Get LLM response
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 300,
    });
    const agentResponse = completion.choices[0].message.content || '';
    // Save agent response
    await addChatMessage({ testId: effectiveTestId, testRunId, personaId, text: agentResponse, role: 'agent' });
    res.json({ answer: agentResponse });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a test run
export const deleteTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findByIdAndDelete(id);
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Helper to build persona context string
function buildPersonaContext(persona: any): string {
  let context = `${persona.name}`;
  if (persona.traits) context += ` (${JSON.stringify(persona.traits)})`;
  if (persona.goals && persona.goals.length) context += `. Goals: ${persona.goals.join(", ")}`;
  if (persona.frustrations && persona.frustrations.length) context += `. Frustrations: ${persona.frustrations.join(", ")}`;
  if (persona.background) context += `. Background: ${persona.background}`;
  if (persona.gender) context += `. Gender: ${persona.gender}`;
  if (persona.preferredDevices && persona.preferredDevices.length) context += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;
  return context;
} 

// Polling endpoint to get the latest TestRun, artifacts, and analysis
export const getTestRunStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate('test persona');
    if (!testRun) return res.status(404).json({ error: "TestRun not found" });
    const artifacts = await Artifact.find({ testRun: id });
    res.json({
      testRun,
      artifacts,
      analysis: testRun.analysis,
      stepsWithScreenshots: testRun.stepsWithScreenshots || [],
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Add stopTestRun, pauseTestRun, resumeTestRun
export const stopTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await stopBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'cancelled'; // Use 'cancelled' for stopped
    testRun.finishedAt = new Date();
    await testRun.save();
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const pauseTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await pauseBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'cancelled'; // Use 'cancelled' for paused (no explicit paused status)
    await testRun.save();
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const resumeTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await resumeBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'running';
    await testRun.save();
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

