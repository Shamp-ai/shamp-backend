import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import { runBrowserAgent } from "../services/laminar.service";
import Artifact from "../models/artifact.model";
import TestRun from "../models/testrun.model";
import { addMemory, searchMemories, addChatMessage } from '../services/agentMemory.service';
import OpenAI from 'openai';
import { analyzeTestRunOutput } from '../services/analysis.service';
import { runBrowserUseTask, getBrowserUseTask, getBrowserUseTaskScreenshots, getBrowserUseTaskMedia, getBrowserUseTaskStatus } from "../services/browseruse.service";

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

// Start a test using Browser Use
export const startTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { testId } = req.body;
    if (!testId) return res.status(400).json({ error: "testId is required" });

    // Fetch test, project, persona
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const project = await Project.findById(test.project);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const persona = await Persona.findById(test.persona);
    if (!persona) return res.status(404).json({ error: "Persona not found" });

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
      return res.status(500).json({ error: "Failed to start Browser Use task", details: (err as Error).message });
    }
    const browserUseTaskId = browserUseTask.id;
    if (!browserUseTaskId) {
      return res.status(500).json({ error: "No task ID returned from Browser Use" });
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
      createdBy: req.user._id,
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

    // Respond immediately with the TestRun (frontend should poll for updates)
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
    } catch (err) {
      status = 'unknown';
    }
    if (status === 'finished' || status === 'stopped') {
      polling = false;
      // Fetch task details (output, steps, etc.)
      let taskDetails = null;
      try {
        taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
      } catch (err) {
        taskDetails = null;
      }
      if (taskDetails) {
        testRun.browserUseLiveUrl = taskDetails.live_url || taskDetails.liveUrl || null;
        testRun.browserUseStatus = taskDetails.status || null;
        testRun.browserUseOutput = taskDetails.output || null;
        testRun.browserUseSteps = taskDetails.steps || null;
        testRun.browserUseBrowserData = taskDetails.browser_data || null;
        if (taskDetails.created_at) testRun.browserUseCreatedAt = new Date(taskDetails.created_at);
        if (taskDetails.finished_at) testRun.browserUseFinishedAt = new Date(taskDetails.finished_at);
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
          // Analyze the output and save to testRun.analysis
          const personaContext = buildPersonaContext(persona);
          const analysis = await analyzeTestRunOutput(
            typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
            personaContext
          );
          testRun.analysis = analysis;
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
      } catch (err) {
        screenshots = [];
      }
      for (const url of screenshots) {
        const artifact = await Artifact.create({
          testRun: testRun._id,
          type: "screenshot",
          url: url ?? '',
          createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
          source: "browseruse",
        });
        testRun.artifacts.push(artifact._id);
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
      } catch (err) {
        media = [];
      }
      for (const url of media) {
        const artifact = await Artifact.create({
          testRun: testRun._id,
          type: "recording",
          url: url ?? '',
          createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
          source: "browseruse",
        });
        testRun.artifacts.push(artifact._id);
      }
      await testRun.save();
      // Optionally, create step artifacts from steps (if available)
      if (Array.isArray(testRun.browserUseSteps)) {
        for (const step of testRun.browserUseSteps) {
          const artifact = await Artifact.create({
            testRun: testRun._id,
            type: "step",
            metadata: step,
            createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
            source: "browseruse",
          });
          testRun.artifacts.push(artifact._id);
        }
        await testRun.save();
      }
      // Mark testRun as succeeded
      testRun.status = 'succeeded';
      testRun.finishedAt = new Date();
      await testRun.save();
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

// Reusable core function for running a test stream
export async function runTestStreamCore({ testRun, test, project, persona, onStreamChunk }: {
  testRun: any;
  test: any;
  project: any;
  persona: any;
  onStreamChunk?: (chunk: any) => Promise<void> | void;
}) {
  // Build prompt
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

  const prompt = `
    You are ${personaDesc}.
    Go to ${project.url}.
    ${loginStep}
    ${test.description ? `Perform the following test: ${test.description}.` : "Perform the test as described."}
    As you perform this test, be very expressive and detailed about your experience, thoughts, and feelings, narrating everything as the persona would. Share your reasoning, reactions, and any challenges or surprises you encounter, so that a human can later understand exactly what you went through during this test.

    For every step you take, always include a summary string describing what you did, your thoughts, and your experience for that step. Never leave the summary empty or null.

    At the end, output ONLY a valid JSON object in the following format:
    {
      "action": {
        "name": "done",
        "params": {
          "output": "A summary of what happened in the test, as the persona."
        }
      }
    }
    Do not include any other fields, parameters, or text.
  `;

  // Retrieve previous agentState and storageState if available
  let previousRun = await TestRun.findOne({ test: test._id }).sort({ finishedAt: -1 });
  let agentState = previousRun?.agentState;
  let storageState = previousRun?.storageState;

  let errorDetails = null;
  let lastChunk = null;
  let sessionUrl = null;
  let traceId = null;
  let isFirstChunk = true;
  try {
    const stream = runBrowserAgent({
      prompt,
      stream: true,
      returnScreenshots: true,
      start_url: project.url,
      agentState,
      storageState,
    });
    for await (const chunk of stream as AsyncIterable<any>) {
      lastChunk = chunk;
      // On first chunk, extract and save session info to TestRun
      if (isFirstChunk) {
        sessionUrl = chunk.trace_url || chunk.sessionUrl || null;
        traceId = chunk.trace_id || chunk.traceId || null;
        if (sessionUrl) testRun.laminarSessionUrl = sessionUrl;
        if (traceId) testRun.laminarTraceId = traceId;
        await testRun.save();
        isFirstChunk = false;
      }
      // Save every step as an Artifact (without sessionUrl/traceId)
      const artifact = await Artifact.create({
        testRun: testRun._id,
        type: "step",
        text: chunk.text || chunk.result || "",
        screenshot: chunk.screenshot || null,
        step: chunk.step ?? null,
        metadata: {
          agentOutput: chunk.text || chunk.result,
          ...chunk,
        },
        createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
        timestamp: new Date(),
      });
      testRun.artifacts.push(artifact._id);
      await testRun.save();
      if (onStreamChunk) await onStreamChunk(chunk);
    }
    // On stream completion, mark run as succeeded
    testRun.status = "succeeded";
    testRun.finishedAt = new Date();
    await testRun.save();
    if (!Array.isArray(test.runs)) test.runs = [];
    test.runs.push(testRun._id);
    await test.save();
    // Store agent's experience as memory (success, use last chunk)
    if (lastChunk) {
      await addMemory({
        testId: test && test._id ? String(test._id) : '',
        testRunId: testRun && testRun._id ? String(testRun._id) : '',
        personaId: persona && persona._id ? String(persona._id) : '',
        text: typeof lastChunk.result === 'string' ? lastChunk.result : JSON.stringify(lastChunk.result || lastChunk.text || ''),
        type: 'result',
        timestamp: new Date(),
      });
      // Automated analysis (on lastChunk.result or lastChunk.text)
      const output = lastChunk.result || lastChunk.text;
      if (typeof output === 'string' && output.length > 0) {
        const analysis = await analyzeTestRunOutput(output, buildPersonaContext(persona));
        testRun.analysis = analysis;
        await testRun.save();
      }
    }
    // On stream completion, after marking run as succeeded, save agentState and storageState if present in lastChunk
    if (lastChunk && lastChunk.agentState) testRun.agentState = lastChunk.agentState;
    if (lastChunk && lastChunk.storageState) testRun.storageState = lastChunk.storageState;
    await testRun.save();
    // Ensure persona is set on testRun if not already
    if (!testRun.persona && persona && persona._id) {
      testRun.persona = persona._id;
      await testRun.save();
    }
    return { success: true, analysis: testRun.analysis };
  } catch (err) {
    errorDetails = (err as Error).message;
    testRun.status = "failed";
    testRun.finishedAt = new Date();
    testRun.error = errorDetails;
    await testRun.save();
    if (!Array.isArray(test.runs)) test.runs = [];
    test.runs.push(testRun._id);
    await test.save();
    // Store agent's experience as memory (failure)
    await addMemory({
      testId: test && test._id ? String(test._id) : '',
      testRunId: testRun && testRun._id ? String(testRun._id) : '',
      personaId: persona && persona._id ? String(persona._id) : '',
      text: errorDetails,
      type: 'error',
      timestamp: new Date(),
    });
    // Automated analysis (on errorDetails)
    if (typeof errorDetails === 'string' && errorDetails.length > 0) {
      const analysis = await analyzeTestRunOutput(errorDetails, buildPersonaContext(persona));
      testRun.analysis = analysis;
      await testRun.save();
    }
    // In error block, also save agentState and storageState if present in lastChunk
    if (lastChunk && lastChunk.agentState) testRun.agentState = lastChunk.agentState;
    if (lastChunk && lastChunk.storageState) testRun.storageState = lastChunk.storageState;
    await testRun.save();
    // Ensure persona is set on testRun if not already
    if (!testRun.persona && persona && persona._id) {
      testRun.persona = persona._id;
      await testRun.save();
    }
    return { success: false, error: errorDetails, analysis: testRun.analysis };
  }
}

export const startTestStream = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    const { testId } = req.body;
    if (!testId) {
      res.status(400).json({ error: "testId is required" });
      return;
    }

    // Fetch test, project, persona
    const test = await Test.findById(testId);
    if (!test) {
      res.status(404).json({ error: "Test not found" });
      return;
    }
    const project = await Project.findById(test.project);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const persona = await Persona.findById(test.persona);
    if (!persona) {
      res.status(404).json({ error: "Persona not found" });
      return;
    }

    // Create a new TestRun
    const testRun = await TestRun.create({
      test: test._id,
      persona: persona._id,
      status: "running",
      artifacts: [],
      createdBy: req.user._id,
      startedAt: new Date(),
    });

    // Set up SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Use the reusable core function
    const result = await runTestStreamCore({
      testRun, test, project, persona,
      onStreamChunk: async (chunk) => {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
    });
    // After stream, send analysis as a final SSE event
    if (result && result.analysis) {
      res.write(`data: ${JSON.stringify({ analysis: result.analysis })}\n\n`);
    }
    res.end();
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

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

// Cancel a running test
export const cancelTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    if (testRun.status !== 'running') {
      return res.status(400).json({ error: "Test run is not running and cannot be cancelled" });
    }
    testRun.status = 'cancelled';
    testRun.finishedAt = new Date();
    await testRun.save();
    res.json({ success: true, testRun });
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
    res.json({ testRun, artifacts, analysis: testRun.analysis });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

