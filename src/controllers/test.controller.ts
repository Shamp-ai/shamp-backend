import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import { runBrowserAgent } from "../services/laminar.service";
import Artifact from "../models/artifact.model";
import TestRun from "../models/testrun.model";
import { addMemory, searchMemories, addChatMessage } from '../services/agentMemory.service';
import OpenAI from 'openai';
import TestSchedule from '../models/testSchedule.model';
import cronParser from 'cron-parser';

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

// Start a test using Laminar Index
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

    // Create a new TestRun
    const testRun = await TestRun.create({
      test: test._id,
      status: "running",
      artifacts: [],
      createdBy: req.user._id,
      startedAt: new Date(),
    });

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
    `;

    // In startTest, before calling runBrowserAgent, retrieve previous agentState and storageState if available
    let previousRun = await TestRun.findOne({ test: test._id }).sort({ finishedAt: -1 });
    let agentState = previousRun?.agentState;
    let storageState = previousRun?.storageState;
    let laminarResult = null;
    let artifact = null;
    let errorDetails = null;
    try {
      laminarResult = await runBrowserAgent({ prompt, start_url: project.url, returnScreenshots: false, agentState, storageState });
      const laminarOutput = laminarResult && laminarResult.result ? laminarResult.result : "";
      artifact = await Artifact.create({
        type: "video",
        // @ts-ignore
        url: laminarResult && laminarResult.trace_url ? laminarResult.trace_url : "",
        laminarSessionUrl: laminarResult && laminarResult.trace_url ? laminarResult.trace_url : "",
        laminarTraceId: laminarResult && laminarResult.trace_id ? laminarResult.trace_id : "",
        metadata: {
          // @ts-ignore
          laminarTraceId: laminarResult && laminarResult.trace_id,
          laminarResult: laminarOutput,
        },
        createdBy: req.user._id,
      });
      testRun.artifacts.push(artifact._id);
      testRun.status = "succeeded";
      testRun.finishedAt = new Date();
      // Save agentState and storageState for session continuity
      if (laminarResult && laminarResult.agentState) testRun.agentState = laminarResult.agentState;
      if (laminarResult && laminarResult.storageState) testRun.storageState = laminarResult.storageState;
      await testRun.save();
      // Store agent's experience as memory (success)
      await addMemory({
        testId: test._id.toString(),
        testRunId: testRun._id.toString(),
        personaId: persona._id.toString(),
        text: typeof laminarOutput === 'string' ? laminarOutput : JSON.stringify(laminarOutput),
        type: 'result',
        timestamp: new Date(),
      });
      // Add run to test after completion
      if (!Array.isArray(test.runs)) test.runs = [];
      test.runs.push(testRun._id);
      await test.save();
    } catch (err) {
      errorDetails = (err as Error).message;
      // Even on failure, create an artifact with error info
      artifact = await Artifact.create({
        type: "video",
        // @ts-ignore
        url: (laminarResult && laminarResult.trace_url) || "",
        laminarSessionUrl: laminarResult && laminarResult.trace_url ? laminarResult.trace_url : "",
        laminarTraceId: laminarResult && laminarResult.trace_id ? laminarResult.trace_id : "",
        metadata: {
          // @ts-ignore
          laminarTraceId: laminarResult && laminarResult.trace_id,
          laminarResult: laminarResult && laminarResult.result ? laminarResult.result : "",
          error: errorDetails,
        },
        createdBy: req.user._id,
      });
      testRun.artifacts.push(artifact._id);
      testRun.status = "failed";
      testRun.finishedAt = new Date();
      testRun.error = errorDetails;
      // In startTest error block, also save agentState and storageState if present
      if (laminarResult && laminarResult.agentState) testRun.agentState = laminarResult.agentState;
      if (laminarResult && laminarResult.storageState) testRun.storageState = laminarResult.storageState;
      await testRun.save();
      // Store agent's experience as memory (failure)
      await addMemory({
        testId: test._id.toString(),
        testRunId: testRun._id.toString(),
        personaId: persona._id.toString(),
        text: errorDetails,
        type: 'error',
        timestamp: new Date(),
      });
      // Add run to test after failure
      if (!Array.isArray(test.runs)) test.runs = [];
      test.runs.push(testRun._id);
      await test.save();
      return res.status(500).json({
        error: "Laminar agent failed",
        details: errorDetails,
        artifact,
        testRun,
      });
    }

    res.json({
      message: "Test started.",
      laminarResult: laminarResult && laminarResult.result ? laminarResult.result : "",
      artifact,
      testRun,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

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
        createdBy: testRun.createdBy,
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
        testId: test._id.toString(),
        testRunId: testRun._id.toString(),
        personaId: persona._id.toString(),
        text: typeof lastChunk.result === 'string' ? lastChunk.result : JSON.stringify(lastChunk.result || lastChunk.text || ''),
        type: 'result',
        timestamp: new Date(),
      });
    }
    // On stream completion, after marking run as succeeded, save agentState and storageState if present in lastChunk
    if (lastChunk && lastChunk.agentState) testRun.agentState = lastChunk.agentState;
    if (lastChunk && lastChunk.storageState) testRun.storageState = lastChunk.storageState;
    await testRun.save();
    return { success: true };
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
      testId: test._id.toString(),
      testRunId: testRun._id.toString(),
      personaId: persona._id.toString(),
      text: errorDetails,
      type: 'error',
      timestamp: new Date(),
    });
    // In error block, also save agentState and storageState if present in lastChunk
    if (lastChunk && lastChunk.agentState) testRun.agentState = lastChunk.agentState;
    if (lastChunk && lastChunk.storageState) testRun.storageState = lastChunk.storageState;
    await testRun.save();
    return { success: false, error: errorDetails };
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
    await runTestStreamCore({
      testRun, test, project, persona,
      onStreamChunk: async (chunk) => {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
    });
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

export const scheduleTestRun = async (req: Request, res: Response) => {
  try {
    const { testId, personaId, scheduledFor } = req.body;
    if (!testId || !personaId || !scheduledFor) {
      return res.status(400).json({ error: "testId, personaId, and scheduledFor are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Optionally validate test and persona exist
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const persona = await Persona.findById(personaId);
    if (!persona) return res.status(404).json({ error: "Persona not found" });

    const testRun = await TestRun.create({
      test: testId,
      status: "pending",
      artifacts: [],
      createdBy: req.user._id,
      scheduledFor: new Date(scheduledFor),
      startedAt: null,
    });
    res.status(201).json(testRun);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Create a recurring schedule
export const createRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { testId, personaId, recurrenceRule } = req.body;
    if (!testId || !personaId || !recurrenceRule) {
      return res.status(400).json({ error: "testId, personaId, and recurrenceRule are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Validate cron rule
    try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
    // Validate test and persona
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const persona = await Persona.findById(personaId);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    // Calculate next run
    const interval = cronParser.parse(recurrenceRule);
    const nextRun = interval.next().toDate();
    const schedule = await TestSchedule.create({
      test: testId,
      persona: personaId,
      recurrenceRule,
      nextRun,
      active: true,
      createdBy: req.user._id,
    });
    res.status(201).json(schedule);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a recurring schedule
export const updateRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { recurrenceRule, active } = req.body;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    if (recurrenceRule) {
      try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
      schedule.recurrenceRule = recurrenceRule;
      // Recalculate next run
      const interval = cronParser.parse(recurrenceRule);
      schedule.nextRun = interval.next().toDate();
    }
    if (typeof active === 'boolean') schedule.active = active;
    await schedule.save();
    res.json(schedule);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a recurring schedule
export const deleteRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await TestSchedule.findByIdAndDelete(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// List all recurring schedules (optionally filter by test or user)
export const getRecurringSchedules = async (req: Request, res: Response) => {
  try {
    const { testId, createdBy } = req.query;
    const filter: any = {};
    if (testId) filter.test = testId;
    if (createdBy) filter.createdBy = createdBy;
    const schedules = await TestSchedule.find(filter).populate('test persona');
    res.json(schedules);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 