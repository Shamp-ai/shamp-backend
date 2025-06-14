import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import Artifact from "../models/artifact.model";
import TestRun from "../models/testrun.model";
import { addMemory, searchMemories, addChatMessage, getChatHistory as getChatHistoryService } from '../services/agentMemory.service';
import OpenAI from 'openai';
import { runBrowserUseTask, getBrowserUseTaskStatus, stopBrowserUseTask, pauseBrowserUseTask, resumeBrowserUseTask, getBrowserUseTaskMedia } from "../services/browseruse.service";
import { personaTaskPrompt, overrideSystemMessagePrompt } from '../prompts/testrun.prompts';
import { chatAgentPrompt } from '../prompts/chat.prompts';
import { decrypt } from '../utils/crypto';
import User from '../models/user.model';
import NodeCache from 'node-cache';

const cache = new NodeCache({ stdTTL: 600 }); // 10 minutes TTL
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

// Core function to start a Browser Use test and handle background polling
export async function runBrowserUseTestRunCore({ testId, userId, personaId, io }: { testId: string, userId: string, personaId?: string, io: any }) {
    // Fetch test, project, persona
    const test = await Test.findById(testId);
  if (!test) throw new Error("Test not found");
    const project = await Project.findById(test.project);
  if (!project) throw new Error("Project not found");
    const persona = await Persona.findById(personaId || test.persona);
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
  if (project.authCredentials && Object.keys(project.authCredentials).length) {
    // Decrypt credentials for agent use only
    const decryptedAuth = Object.fromEntries(
      Object.entries(project.authCredentials).map(([k, v]) => {
        try {
          return [k, decrypt(v)];
        } catch {
          return [k, ''];
        }
      })
    );
    loginStep = "Log in with the following credentials: " +
      Object.entries(decryptedAuth).map(([k, v]) => `${k}: ${v}`).join(", ") + ".";
  }

  let paymentStep = "";
  if (project.paymentCredentials && Object.keys(project.paymentCredentials).length) {
    const decryptedPayment = Object.fromEntries(
      Object.entries(project.paymentCredentials).map(([k, v]) => {
        try {
          return [k, decrypt(v)];
        } catch {
          return [k, ''];
        }
      })
    );
    paymentStep = "Use the following payment credentials for any payment or checkout flows: " +
      Object.entries(decryptedPayment).map(([k, v]) => `${k}: ${v}`).join(", ") + ".";
  }

  // Use prompt from prompts/testrun.prompts.ts
  const task = personaTaskPrompt(personaDesc, project.url, loginStep, paymentStep, test.description || '');
  const overrideSystemMessage = overrideSystemMessagePrompt(paymentStep);

  // Start Browser Use task
  let browserUseTask;
  try {
    browserUseTask = await runBrowserUseTask({ task, overrideSystemMessage, browserSettings: { user_data_dir: null } });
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

  // Start background polling for status/recordings
  pollBrowserUseStatusAndArtifacts(testRun._id, io);
  // Start background processing for screenshots/steps/analysis
  finalizeTestRun(testRun._id, test, project, persona, io);

  return testRun;
}

// HTTP controller for starting a test
export const startTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { testId } = req.body;
    if (!testId) return res.status(400).json({ error: "testId is required" });
    const test = await Test.findById(testId).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const io = req.app.get('io');
    const testRun = await runBrowserUseTestRunCore({ testId, userId: req.user._id, io });
    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('testRun:started', { testRun });
    }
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
  persona: any,
  io: any
) {
  const TestRun = (await import('../models/testrun.model')).default;
  // Use statically imported Artifact model
  const { addMemory } = await import('../services/agentMemory.service');
  const { analyzeTestRunOutput } = await import('../services/analysis.service');
  const { getBrowserUseTask, getBrowserUseTaskScreenshots, getBrowserUseTaskMedia, getBrowserUseTaskStatus } = await import('../services/browseruse.service');

  let polling = true;
  let pollInterval = 5000; // 5 seconds

  let testRun = await TestRun.findById(testRunId);
  if (!testRun) return;

  let screenshotsProcessed = false;
  let stepsProcessed = false;
  let recordingsProcessed = false;
  let analysisProcessed = false;

  while (polling) {
    let status = 'unknown';
    try {
      const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
      if (statusData && statusData.status) status = statusData.status;
    } catch (err) {
      status = 'unknown';
    }
    // Always update the testRun's browserUseStatus to the latest polled status
    testRun.browserUseStatus = status;
    await testRun.save();
    // Always fetch the latest testRun from DB
    testRun = await TestRun.findById(testRunId);
    if (!testRun) return;

    // PHASE 1: Process screenshots/steps/analysis if status is finished and not yet processed
    if (status === 'finished' && (!screenshotsProcessed || !stepsProcessed || !analysisProcessed)) {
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
        if (taskDetails.output && !analysisProcessed) {
          await addMemory({
            testId: test && test._id ? String(test._id) : '',
            testRunId: testRun && testRun._id ? String(testRun._id) : '',
            personaId: persona && persona._id ? String(persona._id) : '',
            text: typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
            type: 'result',
            timestamp: new Date(),
          });
        }
        // Screenshots
        if (!screenshotsProcessed) {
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
            try {
              const artifact = await Artifact.create({
                testRun: testRun._id,
                type: "screenshot",
                url: url ?? '',
                createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
                source: "browseruse",
              });
              testRun.artifacts.push(artifact._id);
              // Emit artifact event
              if (io) {
                io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
              }
            } catch (err) {}
          }
          await testRun.save();
          screenshotsProcessed = true;
        }
        // Steps
        if (!stepsProcessed && Array.isArray(testRun.browserUseSteps)) {
          const screenshotsArr = await Artifact.find({ testRun: testRun._id, type: 'screenshot' });
          for (let i = 0; i < testRun.browserUseSteps.length; i++) {
            const step = testRun.browserUseSteps[i];
            const screenshotUrl = screenshotsArr[i] ? screenshotsArr[i].url : null;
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
              // Emit artifact event
              if (io) {
                io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
              }
            } catch (err) {}
          }
          // Build stepsWithScreenshots array and store on testRun
          testRun.stepsWithScreenshots = testRun.browserUseSteps.map((step, i) => ({
            step,
            screenshot: screenshotsArr[i] ? screenshotsArr[i].url : null,
          }));
          await testRun.save();
          stepsProcessed = true;
        }
        // Step memories
        if (stepsProcessed) {
          const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
          for (const artifact of stepArtifacts) {
            const stepText = artifact.metadata && artifact.metadata.evaluation_previous_goal ? artifact.metadata.evaluation_previous_goal : '';
            if (stepText) {
              await addMemory({
                testId: test && test._id ? String(test._id) : '',
                testRunId: testRun && testRun._id ? String(testRun._id) : '',
                personaId: persona && persona._id ? String(persona._id) : '',
                text: stepText,
                type: 'step',
                timestamp: artifact.createdAt || new Date(),
              });
            }
          }
        }
        // Analysis
        if (!analysisProcessed && taskDetails.output) {
          const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
          const personaContext = buildPersonaContext(persona);
          const stepsWithContext = stepArtifacts.map(artifact => ({
            evaluation_previous_goal: artifact.metadata && artifact.metadata.evaluation_previous_goal ? artifact.metadata.evaluation_previous_goal : ''
          }));
          const analysis = await analyzeTestRunOutput(
            typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
            personaContext,
            stepsWithContext
          );
          testRun.analysis = analysis;
          // Set status based on analysis.success if present
          if (analysis && typeof analysis.success === 'string') {
            if (analysis.success === 'yes') {
              testRun.status = 'succeeded';
              testRun.finishedAt = new Date();
              // Emit finished event
              if (io) {
                io.emit('testRun:finished', { testRunId: testRun._id });
              }
            } else if (analysis.success === 'partial' || analysis.success === 'no') {
              testRun.status = 'failed';
              testRun.finishedAt = new Date();
              // Emit failed event
              if (io) {
                io.emit('testRun:failed', { testRunId: testRun._id });
              }
            }
          }
          await testRun.save();
          analysisProcessed = true;
          // Emit test updated event so UIs can refresh test status/counts
          if (io && test && test._id) {
            io.emit('test:updated', { _id: String(test._id) });
          }
        }
      }
    }
    // PHASE 2: Process recordings if the task reports it is stopped or finished and recordings haven't been handled yet.
    // Do NOT break on 'finished'—keep polling until 'stopped', 'failed', or 'cancelled'.
    if ((status === 'stopped') && !recordingsProcessed) {
      let media = [];
      try {
        const mediaData = await getBrowserUseTaskMedia(testRun.browserUseTaskId ?? '');
        if (Array.isArray(mediaData)) {
          media = mediaData;
        } else if (mediaData && Array.isArray(mediaData.media)) {
          media = mediaData.media;
        } else if (mediaData && Array.isArray(mediaData.recordings)) {
          media = mediaData.recordings;
        }
      } catch (err) {
        media = [];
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
          if (io) {
            io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
          }
        } catch (err) {}
      }
      if (media.length > 0) {
        testRun.browserUseStatus = 'stopped';
        testRun.status = 'succeeded';
        testRun.finishedAt = new Date();
        await testRun.save();
        recordingsProcessed = true;

        // Emit event and optionally stop polling if task fully stopped
        if (io) {
          const evt = status === 'stopped' ? 'testRun:stopped' : 'testRun:finished';
          io.emit(evt, { testRunId: testRun._id });
          if (test && test._id) {
            io.emit('test:updated', { _id: String(test._id) });
          }
        }
      } else {
        // No recordings yet; if task isn't stopped, keep polling.
        if (status === 'stopped') {
          // Task stopped but still no media; mark status and exit loop to allow final check to handle.
          testRun.browserUseStatus = 'stopped';
          await testRun.save();
          polling = false;
          break;
        }
        // If status is only "finished" and no media yet, continue polling.
      }
    }
    if (status === 'stopped' || status === 'failed' || status === 'cancelled') {
      polling = false;
      if (status === 'failed' || status === 'cancelled') {
        testRun.status = 'failed';
        testRun.finishedAt = new Date();
        await testRun.save();
        // Emit failed/cancelled event
        if (io) {
          io.emit('testRun:failed', { testRunId: testRun._id });
        }
      }
      break;
    }
    // Wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }

  // FINAL CHECK: After polling, ensure all artifacts are fetched
  testRun = await TestRun.findById(testRunId);
  if (!testRun) return;
  // Always update browserUseStatus to the latest status from Browser-Use in the final check
  let finalStatus = 'unknown';
  try {
    const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
    if (statusData && statusData.status) finalStatus = statusData.status;
  } catch (err) {
    finalStatus = 'unknown';
  }
  testRun.browserUseStatus = finalStatus;
  await testRun.save();
  // If screenshots/steps/analysis not processed, do it now
  if (!screenshotsProcessed || !stepsProcessed || !analysisProcessed) {
    let taskDetails = null;
    try {
      taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
    } catch (err) {
      taskDetails = null;
    }
    if (taskDetails) {
      // Screenshots
      if (!screenshotsProcessed) {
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
          try {
            const artifact = await Artifact.create({
              testRun: testRun._id,
              type: "screenshot",
              url: url ?? '',
              createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
              source: "browseruse",
            });
            testRun.artifacts.push(artifact._id);
            // Emit artifact event
            if (io) {
              io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
            }
          } catch (err) {}
        }
        await testRun.save();
      }
      // Steps
      if (!stepsProcessed && Array.isArray(testRun.browserUseSteps)) {
        const screenshotsArr = await Artifact.find({ testRun: testRun._id, type: 'screenshot' });
        for (let i = 0; i < testRun.browserUseSteps.length; i++) {
          const step = testRun.browserUseSteps[i];
          const screenshotUrl = screenshotsArr[i] ? screenshotsArr[i].url : null;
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
            // Emit artifact event
            if (io) {
              io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
            }
          } catch (err) {}
        }
        // Build stepsWithScreenshots array and store on testRun
        testRun.stepsWithScreenshots = testRun.browserUseSteps.map((step, i) => ({
          step,
          screenshot: screenshotsArr[i] ? screenshotsArr[i].url : null,
        }));
        await testRun.save();
      }
      // Step memories
      if (stepsProcessed) {
        const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
        for (const artifact of stepArtifacts) {
          const stepText = artifact.metadata && artifact.metadata.evaluation_previous_goal ? artifact.metadata.evaluation_previous_goal : '';
          if (stepText) {
            await addMemory({
              testId: test && test._id ? String(test._id) : '',
              testRunId: testRun && testRun._id ? String(testRun._id) : '',
              personaId: persona && persona._id ? String(persona._id) : '',
              text: stepText,
              type: 'step',
              timestamp: artifact.createdAt || new Date(),
            });
          }
        }
      }
      // Analysis
      if (!analysisProcessed && taskDetails.output) {
        const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
        const personaContext = buildPersonaContext(persona);
        const stepsWithContext = stepArtifacts.map(artifact => ({
          evaluation_previous_goal: artifact.metadata && artifact.metadata.evaluation_previous_goal ? artifact.metadata.evaluation_previous_goal : ''
        }));
        const analysis = await analyzeTestRunOutput(
          typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
          personaContext,
          stepsWithContext
        );
        testRun.analysis = analysis;
        // Set status based on analysis.success if present
        if (analysis && typeof analysis.success === 'string') {
          if (analysis.success === 'yes') {
            testRun.status = 'succeeded';
            testRun.finishedAt = new Date();
            // Emit finished event
            if (io) {
              io.emit('testRun:finished', { testRunId: testRun._id });
            }
          } else if (analysis.success === 'partial' || analysis.success === 'no') {
            testRun.status = 'failed';
            testRun.finishedAt = new Date();
            // Emit failed event
            if (io) {
              io.emit('testRun:failed', { testRunId: testRun._id });
            }
          }
        }
        await testRun.save();
        analysisProcessed = true;
        // Emit test updated event so UIs can refresh test status/counts
        if (io && test && test._id) {
          io.emit('test:updated', { _id: String(test._id) });
        }
      }
    }
  }
}

// Polls Browser-Use status and saves recordings as artifacts, emitting events as needed
async function pollBrowserUseStatusAndArtifacts(testRunId: string, io: any) {
  const TestRun = (await import('../models/testrun.model')).default;
  const Artifact = (await import('../models/artifact.model')).default;
  const { getBrowserUseTaskStatus, getBrowserUseTaskMedia } = await import('../services/browseruse.service');
  let polling = true;
  let pollInterval = 5000;
  let testRun = await TestRun.findById(testRunId);
  if (!testRun) return;
  let recordingsProcessed = false;
  while (polling) {
    let status = 'unknown';
    try {
      const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
      if (statusData && statusData.status) status = statusData.status;
    } catch (err) {
      status = 'unknown';
    }
    testRun.browserUseStatus = status;
    await testRun.save();
    testRun = await TestRun.findById(testRunId);
    if (!testRun) return;
    if ((status === 'stopped') && !recordingsProcessed) {
      let media = [];
      try {
        const mediaData = await getBrowserUseTaskMedia(testRun.browserUseTaskId ?? '');
        if (Array.isArray(mediaData)) {
          media = mediaData;
        } else if (mediaData && Array.isArray(mediaData.media)) {
          media = mediaData.media;
        } else if (mediaData && Array.isArray(mediaData.recordings)) {
          media = mediaData.recordings;
        }
      } catch (err) {
        media = [];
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
          if (io) {
            io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
          }
        } catch (err) {}
      }
      if (media.length > 0) {
        testRun.browserUseStatus = 'stopped';
        testRun.status = 'succeeded';
        testRun.finishedAt = new Date();
        await testRun.save();
        recordingsProcessed = true;
        if (io) {
          io.emit('testRun:stopped', { testRunId: testRun._id });
        }
      } else {
        if (status === 'stopped') {
          testRun.browserUseStatus = 'stopped';
          await testRun.save();
          polling = false;
          break;
        }
      }
    }
    if (status === 'stopped' || status === 'failed' || status === 'cancelled') {
      polling = false;
      if (status === 'failed' || status === 'cancelled') {
        testRun.status = 'failed';
        testRun.finishedAt = new Date();
        await testRun.save();
        if (io) {
          io.emit('testRun:failed', { testRunId: testRun._id });
        }
      }
      break;
    }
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
        populate: { path: 'persona createdBy' }
      });
      if (!testRun) return res.status(404).json({ error: "TestRun not found" });
      test = testRun.test;
      if (!test || typeof test !== 'object' || !('description' in test) || !('persona' in test)) {
        return res.status(500).json({ error: "TestRun.test is not populated correctly." });
      }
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
      // Admin group check
      const creator = (test as any).createdBy;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      const requestingUser = await User.findById(req.user._id);
      if (!requestingUser) {
        return res.status(401).json({ error: "User not found" });
      }
      if (!requestingUser.invitedBy) {
        if (requestingUser._id.toString() !== owningAdminId) {
          return res.status(403).json({ error: 'Forbidden' });
        }
      } else {
        if (requestingUser.invitedBy.toString() !== owningAdminId) {
          return res.status(403).json({ error: 'Forbidden' });
        }
      }
    } else {
      // Chat about the whole test (aggregate)
      test = await Test.findById(testId).populate('persona createdBy');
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
      // Admin group check
      const creator = (test as any).createdBy;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      const requestingUser = await User.findById(req.user._id);
      if (!requestingUser) {
        return res.status(401).json({ error: "User not found" });
      }
      if (!requestingUser.invitedBy) {
        if (requestingUser._id.toString() !== owningAdminId) {
          return res.status(403).json({ error: 'Forbidden' });
        }
      } else {
        if (requestingUser.invitedBy.toString() !== owningAdminId) {
          return res.status(403).json({ error: 'Forbidden' });
        }
      }
    }

    // Save user message
    await addChatMessage({ testId: effectiveTestId, testRunId, personaId, text: message, role: 'user' });
    // Emit chat event for user message
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:chatMessage', {
        testId: effectiveTestId,
        testRunId,
        personaId,
        message,
        role: 'user'
      });
    }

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

    const prompt = chatAgentPrompt(
      contextLine,
      personaName,
      personaTraits,
      testDescription,
      memories.map(m => ({ text: m.text })),
      message
    );

    // Get LLM response
    const completion = await openai.chat.completions.create({
      model: 'gpt-4.1',
      messages: [{ role: 'system', content: prompt }],
      max_tokens: 300,
    });
    const agentResponse = completion.choices[0].message.content || '';
    // Save agent response
    await addChatMessage({ testId: effectiveTestId, testRunId, personaId, text: agentResponse, role: 'agent' });
    // Emit chat event for agent message
    if (io) {
      io.emit('testRun:chatMessage', {
        testId: effectiveTestId,
        testRunId,
        personaId,
        message: agentResponse,
        role: 'agent'
      });
    }
    res.json({ answer: agentResponse });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

const checkTestRunAdminGroup = async (testRunId: string, userId: string) => {
  const testRun = await TestRun.findById(testRunId).populate({ path: 'test', populate: { path: 'createdBy' } });
  if (!testRun || !testRun.test) return false;
  const creator = (testRun.test as any).createdBy;
  let owningAdminId;
  if (!creator.invitedBy) {
    owningAdminId = creator._id.toString();
  } else {
    owningAdminId = creator.invitedBy.toString();
  }
  const requestingUser = await User.findById(userId);
  if (!requestingUser) return false;
  if (!requestingUser.invitedBy) {
    return requestingUser._id.toString() === owningAdminId;
  } else {
    return requestingUser.invitedBy.toString() === owningAdminId;
  }
};

// Move a test run to trash (soft delete)
export const moveTestRunToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const testRun = await TestRun.findById(req.params.id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    // Invalidate cache for this admin group and test run
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`testRunStatus:${adminId}:${testRun._id}`);
    }
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    testRun.trashed = true;
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:trashed', { _id: testRun._id });
    }
    res.json({ message: "Test run moved to trash", testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update deleteTestRun to enforce admin/creator only
export const deleteTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    // Invalidate cache for this admin group and test run
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`testRunStatus:${adminId}:${testRun._id}`);
    }
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Delete all artifacts associated with this test run
    const Artifact = (await import('../models/artifact.model')).default;
    await Artifact.deleteMany({ testRun: testRun._id });
    await testRun.deleteOne();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:deleted', { _id: id });
    }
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
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const testRun = await TestRun.findById(id).populate({ path: 'test persona artifacts', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "TestRun not found" });
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    res.json(testRun);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update stopTestRun, pauseTestRun, resumeTestRun to enforce admin/creator only
export const stopTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    // Invalidate cache for this admin group and test run
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`testRunStatus:${adminId}:${testRun._id}`);
    }
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await stopBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'cancelled'; // Use 'cancelled' for stopped
    testRun.finishedAt = new Date();
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:stopped', { _id: testRun._id });
    }
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const pauseTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    // Invalidate cache for this admin group and test run
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`testRunStatus:${adminId}:${testRun._id}`);
    }
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await pauseBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'cancelled'; // Use 'cancelled' for paused (no explicit paused status)
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:paused', { _id: testRun._id });
    }
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const resumeTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    // Invalidate cache for this admin group and test run
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`testRunStatus:${adminId}:${testRun._id}`);
    }
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    await resumeBrowserUseTask(testRun.browserUseTaskId);
    testRun.status = 'running';
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:resumed', { _id: testRun._id });
    }
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getChatHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { testId, testRunId, personaId } = req.query;
    if (!testId) {
      return res.status(400).json({ error: "testId is required" });
    }
    // Admin group access control (same as chatWithAgent)
    let test;
    if (testRunId) {
      const testRun = await TestRun.findById(testRunId).populate({
        path: 'test',
        populate: { path: 'createdBy' }
      });
      if (!testRun) return res.status(404).json({ error: "TestRun not found" });
      test = testRun.test;
    } else {
      test = await Test.findById(testId).populate('createdBy');
      if (!test) return res.status(404).json({ error: "Test not found" });
    }
    const creator = (test as any).createdBy;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const messages = await getChatHistoryService({
      testId: testId as string,
      testRunId: testRunId as string | undefined,
      personaId: personaId as string | undefined,
    });
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get total successful test runs count (analytics)
export const getSuccessfulTestRunsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // Find all test runs accessible to this user
    const allTestRuns = await TestRun.find({ status: 'succeeded' }).populate({ path: 'test', populate: { path: 'createdBy' } });
    let count = 0;
    for (const testRun of allTestRuns) {
      const test = testRun.test as any;
      if (!test || !test.createdBy) continue;
      let owningAdminId;
      if (!test.createdBy.invitedBy) {
        owningAdminId = test.createdBy._id.toString();
      } else {
        owningAdminId = test.createdBy.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        if (requestingUser._id.toString() === owningAdminId) {
          count++;
        }
      } else {
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          count++;
        }
      }
    }
    res.json({ count });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get total failed test runs count (analytics)
export const getFailedTestRunsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // Find all test runs accessible to this user
    const allTestRuns = await TestRun.find({ status: 'failed' }).populate({ path: 'test', populate: { path: 'createdBy' } });
    let count = 0;
    for (const testRun of allTestRuns) {
      const test = testRun.test as any;
      if (!test || !test.createdBy) continue;
      let owningAdminId;
      if (!test.createdBy.invitedBy) {
        owningAdminId = test.createdBy._id.toString();
      } else {
        owningAdminId = test.createdBy.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        if (requestingUser._id.toString() === owningAdminId) {
          count++;
        }
      } else {
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          count++;
        }
      }
    }
    res.json({ count });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getTestRunMedia = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "TestRun not found" });
    const allowed = await checkTestRunAdminGroup(testRun._id.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (!testRun.browserUseTaskId) {
      return res.status(400).json({ error: 'No browserUseTaskId for this test run' });
    }
    const mediaData = await getBrowserUseTaskMedia(testRun.browserUseTaskId);

    // Normalize media array
    let mediaArr: string[] = [];
    if (Array.isArray(mediaData)) mediaArr = mediaData;
    else if (mediaData && Array.isArray((mediaData as any).media)) mediaArr = (mediaData as any).media;
    else if (mediaData && Array.isArray((mediaData as any).recordings)) mediaArr = (mediaData as any).recordings;

    // If a recording artifact already exists for this test run, assume media is already saved
    const recordingExists = await Artifact.exists({ testRun: testRun._id, type: 'recording' });
    if (recordingExists) {
      return res.json(mediaArr);
    }

    const io = req.app.get('io');

    for (const url of mediaArr) {
      // avoid duplicates
      const exists = await Artifact.findOne({ testRun: testRun._id, type: 'recording', url });
      if (exists) continue;
      try {
        const artifact = await Artifact.create({
          testRun: testRun._id,
          type: 'recording',
          url,
          createdBy: req.user._id,
          source: 'browseruse',
        });
        testRun.artifacts.push(artifact._id);
        if (io) io.emit('testRun:artifact', { testRunId: testRun._id, artifact });
      } catch {}
    }

    await testRun.save();

    res.json(mediaArr);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};