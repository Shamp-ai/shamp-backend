import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import Artifact from "../models/artifact.model";
import TestRun from "../models/testrun.model";
import { addMemory, searchMemories, addChatMessage, getChatHistory as getChatHistoryService } from '../services/agentMemory.service';
import OpenAI from 'openai';
import { runBrowserUseTask, getBrowserUseTaskStatus, stopBrowserUseTask, pauseBrowserUseTask, resumeBrowserUseTask, getBrowserUseTaskMedia, createBrowserProfile as buCreateBrowserProfile, deleteBrowserProfile as buDeleteBrowserProfile } from "../services/browseruse.service";
import { checkPermission, trackUsage } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';
import { personaTaskPrompt, overrideSystemMessagePrompt } from '../prompts/testrun.prompts';
import { chatAgentPrompt } from '../prompts/chat.prompts';
import { decrypt } from '../utils/crypto';
import { 
  checkWorkspaceAccess,
  checkTestRunWorkspaceAccess,
} from "../utils/permissions";
import { CloudinaryService } from '../services/cloudinary.service';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

// Core function to start a Browser Use test and handle background polling
export async function runBrowserUseTestRunCore({
  testId,
  userId,
  personaId,
  io,
  existingRun,
  browserViewportWidth,
  browserViewportHeight,
  maxAgentSteps,
}: {
  testId: string;
  userId: string;
  personaId?: string;
  io: any;
  existingRun?: any;
  browserViewportWidth?: number;
  browserViewportHeight?: number;
  maxAgentSteps?: number;
}) {
  // Create a fresh Browser-Use profile for this run so session data is
  // isolated. We fall back to no profile if creation fails.
  // let browserProfileId: string | undefined; // COMMENTED OUT – browser profile creation disabled for now

  // Fetch test, project, persona
  const test = await Test.findById(testId);
  if (!test) throw new Error("Test not found");
  const project = await Project.findById(test.project);
  if (!project) throw new Error("Project not found");

  // ----- Billing: ensure workspace has enough credits (20) to start a test run -----
  const workspaceId = (test as any).workspace ? String((test as any).workspace) : undefined;
  if (!workspaceId) throw new Error('Workspace not found for billing');

  try {
    const perm = await checkPermission(workspaceId, {
      featureId: 'credits',
      requiredBalance: 1,
      // Only verifying balance, deduction happens after run completes
    });
    if (!perm.allowed) {
      throw new Error('Insufficient credits to start test run');
    }
  } catch (billErr:any) {
    throw new Error(`Billing check failed: ${billErr?.message || billErr}`);
  }
  // Use the latest persona (first in array), fallback to test.persona for backward compatibility
  let personaToUse = personaId;
  if (!personaToUse) {
    if (Array.isArray(test.personas) && test.personas.length > 0) {
      personaToUse = String(test.personas[0]);
    } else if (test.persona) {
      personaToUse = String(test.persona);
    }
  }
  const persona = await Persona.findById(personaToUse ? String(personaToUse) : undefined);
  if (!persona) throw new Error("Persona not found");

  // Build task string
  let personaDesc = `${persona.name}`;
  if (persona.traits) personaDesc += ` (${JSON.stringify(persona.traits)})`;
  if (persona.goals && persona.goals.length) personaDesc += `. Goals: ${persona.goals.join(", ")}`;
  if (persona.frustrations && persona.frustrations.length) personaDesc += `. Frustrations: ${persona.frustrations.join(", ")}`;
  if (persona.background) personaDesc += `. Background: ${persona.background}`;
  if (persona.gender) personaDesc += `. Gender: ${persona.gender}`;
  if (persona.preferredDevices && persona.preferredDevices.length) personaDesc += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;

  // Allowed domains are managed on the persona's Agent Profile at test create/update time

  // Add both auth and payment credentials to secrets (max 10 pairs as per API)
  let secrets: Record<string,string> = {};
  const secretsEntries: Array<[string, string]> = [];
  const pushKey = (key: string, value: string) => {
    if (!value || secretsEntries.length >= 10) return;
    if (secretsEntries.some(([k]) => k === key)) return;
    secretsEntries.push([key, value]);
  };
  const addDecrypted = (src: Record<string, unknown> | undefined) => {
    if (!src || !Object.keys(src).length) return;
    for (const [key, encVal] of Object.entries(src)) {
      if (secretsEntries.length >= 10) break;
      let value = '';
      try {
        value = typeof encVal === 'string' ? decrypt(encVal) : '';
      } catch { value = ''; }
      if (!value) continue;
      const k = String(key);
      const v = String(value);
      // 1) Original key and upper-cased variant
      pushKey(k, v);
      pushKey(k.toUpperCase(), v);
      // 2) Minimal, high-signal aliases only
      if (['email', 'username', 'user'].includes(k.toLowerCase())) {
        pushKey('USERNAME', v);
        pushKey('EMAIL', v);
      }
      if (['password', 'pass', 'pwd'].includes(k.toLowerCase())) {
        pushKey('PASSWORD', v);
      }
    }
  };
  addDecrypted(project.authCredentials as any);
  addDecrypted(project.paymentCredentials as any);
  secrets = Object.fromEntries(secretsEntries);

  // Use prompt from prompts/testrun.prompts.ts
  // Build structured task from descriptionBlocks if available (supports extra headings)
  const sanitize = (s: unknown): string => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
  const placeholderSet = new Set([
    'Enter goal here',
    'Enter steps here',
    'Enter success criteria here',
    'Enter stop conditions here',
    'Enter edge cases here',
  ]);
  type BN = { type?: string; content?: unknown; props?: Record<string, unknown> };
  const readInline = (content: unknown): string => {
    if (!Array.isArray(content)) return '';
    return (content as unknown[])
      .map((n) => {
        if (!n) return '';
        if (typeof n === 'string') return n as string;
        const maybe = n as { text?: string; content?: unknown[]; type?: string };
        if (typeof maybe.text === 'string') return maybe.text;
        if (Array.isArray(maybe.content)) return readInline(maybe.content);
        return '';
      })
      .join('')
      .trim();
  };
  const normalizeHeading = (h: string): string => h.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const headingMap: Record<string, 'goal' | 'steps' | 'successCriteria' | 'stopConditions' | 'edgeCases'> = {
    goal: 'goal', objective: 'goal', task: 'goal',
    steps: 'steps', procedure: 'steps', instructions: 'steps', howto: 'steps',
    'success criteria': 'successCriteria', 'acceptance criteria': 'successCriteria', 'definition of done': 'successCriteria', dod: 'successCriteria',
    'stop conditions': 'stopConditions', bounds: 'stopConditions', limits: 'stopConditions', 'when to stop': 'stopConditions',
    'edge cases': 'edgeCases', 'negative paths': 'edgeCases', pitfalls: 'edgeCases',
  };
  const parseBlocks = (blocks: BN[]) => {
    type Acc = {
      goal: string[];
      steps: string[];
      successCriteria: string[];
      stopConditions: string[];
      edgeCases: string[];
      additionalSections: { title: string; lines: string[] }[];
    };
    const acc: Acc = { goal: [], steps: [], successCriteria: [], stopConditions: [], edgeCases: [], additionalSections: [] };
    let current: { key: keyof Acc | null; title?: string } = { key: null };
    const pushLine = (k: keyof Acc, line: string) => {
      if (!line) return;
      if (placeholderSet.has(line)) return;
      // @ts-expect-error index union
      acc[k].push(line);
    };
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const isHeading = ((b?.type ?? '') as string).includes('heading');
      if (isHeading) {
        const titleRaw = readInline(b?.content);
        const titleNorm = normalizeHeading(titleRaw);
        const mapped = headingMap[titleNorm as keyof typeof headingMap];
        if (mapped) {
          current = { key: mapped };
        } else {
          current = { key: null, title: titleRaw || 'Additional' };
          if (!acc.additionalSections.find(s => s.title.toLowerCase() === (current.title || '').toLowerCase())) {
            acc.additionalSections.push({ title: current.title || 'Additional', lines: [] });
          }
        }
        continue;
      }
      const text = readInline(b?.content);
      if (!text) continue;
      if (current.key && current.key !== 'additionalSections') {
        pushLine(current.key as keyof Omit<Acc, 'additionalSections'>, text);
      } else if (current.title) {
        const bucket = acc.additionalSections.find(s => s.title.toLowerCase() === current.title!.toLowerCase());
        if (bucket && !placeholderSet.has(text)) bucket.lines.push(text);
      }
    }
    // enforce caps
    const cap = (arr: string[], max: number) => (arr.length > max ? arr.slice(0, max) : arr);
    acc.steps = cap(acc.steps, 8);
    acc.successCriteria = cap(acc.successCriteria, 8);
    acc.stopConditions = cap(acc.stopConditions, 8);
    acc.edgeCases = cap(acc.edgeCases, 8);
    if (acc.additionalSections.length > 3) acc.additionalSections = acc.additionalSections.slice(0, 3);
    acc.additionalSections = acc.additionalSections.map(s => ({ title: s.title, lines: cap(s.lines, 5) }));
    return acc;
  };
  let structuredDesc: any = null;
  try {
    const rawBlocks = (test as any).descriptionBlocks as unknown[] | undefined;
    if (Array.isArray(rawBlocks) && rawBlocks.length) {
      const parsed = parseBlocks(rawBlocks as BN[]);
      const goal = sanitize(parsed.goal[0] || '');
      structuredDesc = {
        goal: goal || sanitize((test as any).description || ''),
        ...(parsed.steps.length ? { steps: parsed.steps } : {}),
        ...(parsed.successCriteria.length ? { successCriteria: parsed.successCriteria } : {}),
        ...(parsed.stopConditions.length ? { stopConditions: parsed.stopConditions } : {}),
        ...(parsed.edgeCases.length ? { edgeCases: parsed.edgeCases } : {}),
        ...(parsed.additionalSections.length ? { additionalSections: parsed.additionalSections } : {}),
      };
    }
  } catch {}

  const task = personaTaskPrompt(
    personaDesc,
    project.url,
    structuredDesc || (test.description || '')
  );
  // System message is now embedded in the persona's Agent Profile

  // Determine model choice happens below; we'll derive agentLlm after that

  // Extract file names (if any) to pass to Browser-Use
  let includedFileNames: string[] | undefined;
  if (Array.isArray((test as any).files) && (test as any).files.length) {
    includedFileNames = (test as any).files.map((f: any) => f?.fileName).filter(Boolean);
    if (includedFileNames && !includedFileNames.length) includedFileNames = undefined;
  }

  // Optionally create a Browser-Use profile elsewhere; here we may pass an existing profileId if available
  // COMMENTED OUT – browser profile creation disabled for now
  // try {
  //   const isMobileViewport = (vpWidth ?? 0) === 360 && (vpHeight ?? 0) === 800;
  //   const profileResp = await buCreateBrowserProfile({
  //     profile_name: `run-${Date.now()}`,
  //     persist: true,
  //     ad_blocker: true,
  //     proxy: true,
  //     proxy_country_code: 'us',
  //     browser_viewport_width: vpWidth ?? 1280,
  //     browser_viewport_height: vpHeight ?? 960,
  //     ...(isMobileViewport ? { is_mobile: true } : {}),
  //   });
  //   browserProfileId = profileResp.profile_id || profileResp.id || profileResp._id;
  // } catch (err) {
  //   console.warn('Browser-Use profile creation failed, proceeding without profile:', (err as Error).message);
  // }

  // Decide which LLM model to use based on billing – default gpt-4o-mini, upgrade if advanced_model feature allowed
  let modelToUse: string = 'gpt-4o-mini';
  try {
    const permAdvanced = await checkPermission(workspaceId, { featureId: 'advanced_model' });
    if (permAdvanced.allowed) modelToUse = 'gpt-4o';
  } catch {/* ignore errors and keep default */}

  const agentLlm = modelToUse;
  const startUrl = project.url;

  // Start Browser Use task
  let browserUseTask;
  try {
    browserUseTask = await runBrowserUseTask({
      task,
      llm: agentLlm,
      startUrl,
      agentProfileId: (persona as any).agentProfileId,
      secrets,
      includedFileNames,
    });
  } catch (err) {
    throw new Error("Failed to start Browser Use task: " + (err as Error).message);
  }
  const browserUseTaskId = browserUseTask.id;
  const browserUseSessionId = (browserUseTask as any)?.sessionId as string | undefined;
  if (!browserUseTaskId) {
    throw new Error("No task ID returned from Browser Use");
  }

  // Fetch Browser Use task status (lightweight). Default to 'running' to satisfy enum
  let browserUseStatus: string = 'running';
  try {
    const statusData = await getBrowserUseTaskStatus(browserUseTaskId ?? '');
    if (statusData && statusData.status) {
      const s = String(statusData.status).toLowerCase();
      if (s === 'running' || s === 'paused' || s === 'finished' || s === 'stopped') browserUseStatus = s;
    }
  } catch (err) {
    // keep default 'running'
  }

  // Create TestRun with status 'pending' or 'running' and browserUseTaskId
  let testRun;
  if (existingRun) {
    // Augment the already-existing scheduled run row
    testRun = existingRun;
    testRun.browserUseTaskId = browserUseTaskId;
    testRun.browserUseStatus = browserUseStatus;
    testRun.status = browserUseStatus === 'finished' ? 'succeeded' : 'running';
    // if (browserProfileId) (testRun as any).browserUseProfileId = browserProfileId; // COMMENTED OUT – no browser profile
    if (!testRun.workspace && (test as any).workspace) {
      testRun.workspace = (test as any).workspace;
    }
    if (!testRun.startedAt) testRun.startedAt = new Date();
    await testRun.save();
  } else {
    // Immediate (non-scheduled) run – create a new row
    testRun = await TestRun.create({
      test: test._id,
      persona: persona._id,
      status: browserUseStatus === 'finished' ? 'succeeded' : 'running',
      artifacts: [],
      createdBy: userId,
      startedAt: new Date(),
      browserUseTaskId,
      browserUseStatus,
      browserUseCreatedAt: new Date(),
      workspace: (test as any).workspace || undefined,
      // ...(browserProfileId ? { browserUseProfileId: browserProfileId } : {}), // COMMENTED OUT – no browser profile
    });
  }

  // Persist sessionId on the Test for later media retrieval
  try {
    if (browserUseSessionId) {
      (test as any).browserUseSessionId = browserUseSessionId;
      await test.save();
    }
  } catch {}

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
  finalizeTestRun(testRun._id, test, project, persona, io);

  return testRun;
}

// HTTP controller for starting a test
export const startTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { testId } = req.body;
    if (!testId) return res.status(400).json({ error: "testId is required" });
    
    const test = await Test.findById(testId).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test creator is in the user's workspace
    const creator = test.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    
    const io = req.app.get('io');
    const testRun = await runBrowserUseTestRunCore({ testId, userId: req.user._id, io });
    
    // Attach personaName for immediate UI display
    const personaDoc = await Persona.findById(testRun.persona, 'name');
    const testRunPayload = { ...testRun.toObject(), personaName: personaDoc?.name || undefined };
    
    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('testRun:started', { testRun: testRunPayload, workspace: String(testRun.workspace) });
    }
    
    return res.status(201).json({ testRun: testRunPayload, message: 'Test started. Results will be available when the task is finished.' });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to start test run');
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
  const { addMemory } = await import('../services/agentMemory.service');
  const { analyzeTestRunOutput, analyzeTestOutputs } = await import('../services/analysis.service');
  const { getBrowserUseTask, getBrowserUseTaskScreenshots, getBrowserUseTaskStatus, deleteBrowserProfile: buDeleteBrowserProfile } = await import('../services/browseruse.service');
  const Artifact = (await import('../models/artifact.model')).default;

  let testRun = await TestRun.findById(testRunId);
  if (!testRun) { return; }

  // 1. Initialization: Set status and browserUseStatus to 'running' after first status fetch
  let status: 'running' | 'paused' | 'finished' | 'stopped' = 'running';
  try {
    const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
    if (statusData && statusData.status) {
      const s = String(statusData.status).toLowerCase();
      if (s === 'running' || s === 'paused' || s === 'finished' || s === 'stopped') status = s;
    }
  } catch (err) {
    status = 'running';
  }
  testRun.status = 'running';
  testRun.browserUseStatus = 'running';
  if(!(await safeSave(testRun))) return;

  let polling = true;
  let pollInterval = 5000; // 5 seconds
  let lastScreenshotUrls = new Set();
  let lastStepHashes = new Set();
  let analysisProcessed = false;
  let resultMemoryAdded = false;
  let stepsWithScreenshots = [];

  while (polling) {
    // Fetch latest status
    try {
      const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
      if (statusData && statusData.status) {
        const s = String(statusData.status).toLowerCase();
        if (s === 'running' || s === 'paused' || s === 'finished' || s === 'stopped') status = s;
      }
    } catch (err) {
      // keep last known; default remains 'running'
    }
    testRun.browserUseStatus = status;
    if(!(await safeSave(testRun))) return;
    testRun = await TestRun.findById(testRunId);
    if (!testRun) { return; }

    // Only fetch screenshots and steps if status is 'running'
    if (status === 'running') {
      // (Screenshots endpoint is optional now since steps include screenshotUrl)
      // We keep previous artifact pairing as a fallback if needed.
      let screenshots = [] as string[];
      try {
        const screenshotsData = await getBrowserUseTaskScreenshots(testRun.browserUseTaskId ?? '');
        if (Array.isArray(screenshotsData)) screenshots = screenshotsData as string[];
        else if (screenshotsData && Array.isArray((screenshotsData as any).screenshots)) screenshots = (screenshotsData as any).screenshots as string[];
      } catch {}
      if (screenshots.length) {
      for (const url of screenshots) {
        if (!lastScreenshotUrls.has(url)) {
          try {
            const artifact = await Artifact.create({
              testRun: testRun._id,
                type: 'screenshot',
              url: url ?? '',
              createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
                source: 'browseruse',
            });
            testRun.artifacts.push((artifact as any)._id);
            if (io) io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
            lastScreenshotUrls.add(url);
            } catch {}
        }
      }
      if(!(await safeSave(testRun))) return;
      }

      // --- Steps processing ---
      let steps: any[] = [];
      try {
        const taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
        const tdAny = taskDetails as any;
        if (tdAny && Array.isArray(tdAny.steps)) {
          steps = tdAny.steps as any[];
        }
      } catch {}

      // Fetch existing screenshot artifacts just once to align indexes
      const screenshotsArr = await Artifact.find({ testRun: testRun._id, type: 'screenshot' });

      // Count how many non-blank steps we already saved before this cycle
      let realStepIdx: number = stepsWithScreenshots.filter((s: any) => s && s.step && s.step.url && s.step.url !== 'about:blank').length;

      for (let i = 0; i < steps.length; i++) {
        const step = steps[i] as any;
        const stepHash = JSON.stringify(step);
        if (!lastStepHashes.has(stepHash)) {
          // Determine which screenshot (if any) corresponds to this step. Skip placeholder about:blank steps.
          let screenshotUrl: string | null = null;
          // Prefer SDK-provided screenshotUrl on the step itself
          if (step && typeof step.screenshotUrl === 'string' && step.screenshotUrl.trim()) {
            screenshotUrl = step.screenshotUrl as string;
          } else if (step && step.url && step.url !== 'about:blank') {
            // Fallback to previously saved screenshot artifacts if available
            screenshotUrl = (screenshotsArr[realStepIdx] && (screenshotsArr[realStepIdx] as any).url)
              ? String((screenshotsArr[realStepIdx] as any).url)
              : null;
            realStepIdx++;
          }
          try {
            const artifact = await Artifact.create({
              testRun: testRun._id,
              type: 'step',
              metadata: step,
              url: screenshotUrl,
              createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
              source: 'browseruse',
            });
            testRun.artifacts.push((artifact as any)._id);
            if (io) io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
            lastStepHashes.add(stepHash);
            // Memory
            const stepText = step
              ? (step.evaluation_previous_goal || step.evaluationPreviousGoal || '')
              : '';
            if (stepText) {
              await addMemory({
                testId: test && test._id ? String(test._id) : '',
                testRunId: testRun && testRun._id ? String(testRun._id) : '',
                personaId: persona && persona._id ? String(persona._id) : '',
                text: stepText,
                type: 'step',
                timestamp: new Date(),
              });
            }
            // Add to in-memory list used for pairing
            stepsWithScreenshots.push({ step, screenshot: screenshotUrl });
          } catch {}
        }
      }
      testRun.stepsWithScreenshots = stepsWithScreenshots;
      if(!(await safeSave(testRun))) return;
      // Emit full run update so clients that connected late can sync all steps
      if (io) {
        try {
          const plainRun = testRun.toObject ? testRun.toObject() : testRun;
          io.emit('testRun:updated', { testRun: plainRun, workspace: String(testRun.workspace) });
        } catch {/* ignore emit errors */}
      }
    }

    // --- If status is 'finished', analyze output ---
    if (status === 'finished' && !analysisProcessed) {
      let taskDetails: any = null;
      try {
        taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
      } catch (err) {
        taskDetails = null;
      }
      const tdAny = taskDetails as any;
      if (tdAny && typeof tdAny !== 'undefined' && tdAny !== null && typeof tdAny.output !== 'undefined') {
        // Add result memory
        if (!resultMemoryAdded) {
          const rawOutput = typeof tdAny.output === 'string' ? tdAny.output : JSON.stringify(tdAny.output);
          await addMemory({
            testId: test && test._id ? String(test._id) : '',
            testRunId: testRun && testRun._id ? String(testRun._id) : '',
            personaId: persona && persona._id ? String(persona._id) : '',
            text: rawOutput,
            type: 'result',
            timestamp: new Date(),
          });
          resultMemoryAdded = true;
        }
        // Persist raw output
        testRun.browserUseOutput = typeof tdAny.output === 'string'
          ? tdAny.output
          : JSON.stringify(tdAny.output);

        // Analyze
        const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
        const personaContext = buildPersonaContext(persona);
        const stepsWithContext = stepArtifacts.map(artifact => ({
          evaluation_previous_goal:
            artifact?.metadata?.evaluationPreviousGoal ||
            artifact?.metadata?.evaluation_previous_goal ||
            ''
        }));
        const analysis = await analyzeTestRunOutput(
          typeof tdAny.output === 'string' ? tdAny.output : JSON.stringify(tdAny.output),
          personaContext,
          stepsWithContext
        );
        testRun.analysis = analysis;
        // --- Persist issues in dedicated RunIssues collection (only if there are actual issues) ---
        const RunIssues = (await import('../models/issue.model')).default;
        try {
          // Extract issue arrays and check if any contain actual issues
          const uiIssues = Array.isArray(analysis.uiIssues) ? analysis.uiIssues : [];
          const accessibilityIssues = Array.isArray(analysis.accessibilityIssues) ? analysis.accessibilityIssues : [];
          const copyIssues = Array.isArray(analysis.copyIssues) ? analysis.copyIssues : [];
          const interactionIssues = Array.isArray(analysis.interactionIssues) ? analysis.interactionIssues : [];
          const contextConfusion = Array.isArray(analysis.contextConfusion) ? analysis.contextConfusion : [];
          
          // Only create issue document if there are actual issues present
          const hasAnyIssues = uiIssues.length > 0 || 
                              accessibilityIssues.length > 0 || 
                              copyIssues.length > 0 || 
                              interactionIssues.length > 0 || 
                              contextConfusion.length > 0;
          
          if (hasAnyIssues) {
          const createdIssue = await RunIssues.create({
            testRun: testRun._id,
            test: testRun.test,
            testName: test && typeof test === 'object' && 'name' in test ? (test as any).name : undefined,
            persona: testRun.persona,
            personaName: persona && persona.name ? persona.name : undefined,
              uiIssues,
              accessibilityIssues,
              copyIssues,
              interactionIssues,
              contextConfusion,
          });
          // Emit socket event for newly created issues document
          if (io && createdIssue) {
            io.emit('issue:created', { ...createdIssue.toObject(), workspace: String(testRun.workspace) });
            }
          }
        } catch (dupErr: any) {
          if (dupErr && dupErr.code === 11000) {
            /* duplicate key (testRun already stored) – ignore */
          } else {
            throw dupErr;
          }
        }
        // Set status based on analysis.success if present
        if (analysis && typeof analysis.success === 'string') {
          if (analysis.success === 'yes') {
            testRun.status = 'succeeded';
          } else if (analysis.success === 'no' || analysis.success === 'partial') {
            testRun.status = 'failed';
          }
          testRun.finishedAt = new Date();
          if (io) io.emit('testRun:finished', { testRunId: testRun._id, workspace: String(testRun.workspace) });
        }
        if(!(await safeSave(testRun))) return;

        // After saving the individual analysis, trigger an aggregate analysis for the whole test
        try {
          const aggregateResult = await analyzeTestOutputs(String(test._id));
          // Notify front-end that aggregate analysis has been updated (light payload)
          if (io && test && test._id) {
            io.emit('test:aggregateAnalysisUpdated', { _id: String(test._id), latestAnalysis: aggregateResult });
          }
        } catch (err) {
          console.error('Aggregate analysis error:', err);
        }

        analysisProcessed = true;

        // ----- Billing: deduct credits equal to number of steps (1 credit per step) -----
        try {
          const stepsCount = Array.isArray(testRun.stepsWithScreenshots) ? testRun.stepsWithScreenshots.length : 0;
          if (stepsCount > 0 && testRun.workspace) {
            await trackUsage({
              workspaceId: String(testRun.workspace),
              featureId: 'credits',
              value: stepsCount,
              idempotencyKey: `testrun_${testRun._id}`,
            });
          }
        } catch (creditErr) {
          console.error('Autumn trackUsage error (test run steps):', creditErr);
        }

        // Delete the dedicated browser profile
    if ((testRun as any).browserUseProfileId) {
      try { await buDeleteBrowserProfile((testRun as any).browserUseProfileId); } catch {}
    }
        
        // Call cleanup function to stop browser task and emit events
        if (testRun.browserUseTaskId) {
          await cleanupBrowserUseTask(testRunId, io);
        }
        
        if (io && test) {
          // Re-fetch the updated test so it includes the newly saved analysis array
          try {
            const UpdatedTestModel = (await import('../models/test.model')).default;
            const freshTest = await UpdatedTestModel.findById(test._id);
            if (io && freshTest) {
              io.emit('test:updated', freshTest);
            }
          } catch {
            if (io) io.emit('test:updated', test);
          }
        }

        // Stop polling after cleanup
        polling = false;
        break;
      } else {
        // No output to analyze: treat as cancelled
        testRun.status = 'cancelled';
        testRun.finishedAt = new Date();

        // Delete browser profile now that run is stopped
        if ((testRun as any).browserUseProfileId) {
          try { await buDeleteBrowserProfile((testRun as any).browserUseProfileId); } catch {}
        }

        if(!(await safeSave(testRun))) return;
        if (io) io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
        polling = false;
        break;
      }
    }

    // --- If status is 'stopped', save recordings and break ---
    if (status === 'stopped') {
      // Recording saving has been deprecated – we no longer persist or emit recording artifacts
      testRun.browserUseStatus = 'stopped';
      if(!(await safeSave(testRun))) return;

      // Delete dedicated browser profile now that run is stopped
      if ((testRun as any).browserUseProfileId) {
        try { await buDeleteBrowserProfile((testRun as any).browserUseProfileId); } catch {}
      }

      if (io) io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
      polling = false;
      break;
    }

    // Wait before next poll
    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }
}

async function safeSave(run:any){
  try{ await run.save(); }
  catch(err:any){ if(err?.name==='DocumentNotFoundError'){ return false;} throw err; }
  return true;
}

export const chatWithAgent = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // ----- Billing: feature-flag check for chat with persona (boolean) -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'chat_persona', // boolean feature – no balance deduction
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Chat with persona feature not available on current plan', code: perm.code });
      }
    } catch (billErr:any) {
      console.error('Billing check failed (chatPersona):', billErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }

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
      
      // Workspace access check
      const creator = (test as any).createdBy;
      const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
      
      if (!hasAccess) {
          return res.status(403).json({ error: 'Forbidden' });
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
      
      // Workspace access check
      const creator = (test as any).createdBy;
      const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
      
      if (!hasAccess) {
          return res.status(403).json({ error: 'Forbidden' });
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
      model: 'gpt-4o',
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
    handleUnexpectedError(res, err, 'Failed to chat with agent');
  }
};

// Move a test run to trash (soft delete)
export const moveTestRunToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const testRun = await TestRun.findById(req.params.id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // If the run is still executing, stop the Browser-Use task first so it
    // doesn't keep running in the background while the row is hidden.
    if (testRun.browserUseTaskId) {
      try {
        let status = testRun.browserUseStatus;
        if (!status || status === 'running') {
          const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId);
          if (statusData && typeof statusData === 'object' && 'status' in statusData) {
            // @ts-ignore
            status = statusData.status as string;
          }
        }
        if (status === 'running') {
          await stopBrowserUseTask(testRun.browserUseTaskId);
          // Reflect locally so UI shows it as cancelled if fetched later
          testRun.status = 'cancelled';
          testRun.browserUseStatus = 'stopped';
          testRun.finishedAt = new Date();
        }
      } catch {}
    }

    // For runs that haven't started yet, simply cancel them so the worker
    // will no longer pick them up.
    if (testRun.status === 'pending') {
      testRun.status = 'cancelled';
      testRun.finishedAt = new Date();
    }

    testRun.trashed = true;
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:trashed', { _id: testRun._id, workspace: String(testRun.workspace) });
    }
    res.json({ message: "Test run moved to trash", testRun });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to move test run to trash');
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
export const getTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test persona artifacts', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "TestRun not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Only return the requested fields
    const personaName = testRun.persona && typeof testRun.persona === 'object' && 'name' in testRun.persona ? (testRun.persona as any).name : undefined;
    const personaAvatarUrl = testRun.persona && typeof testRun.persona === 'object' && 'avatarUrl' in testRun.persona ? (testRun.persona as any).avatarUrl : undefined;
    const recordings = (testRun.artifacts || []).filter((a: any) => a.type === 'recording');
    res.json({
      _id: testRun._id,
      personaName,
      personaAvatarUrl,
      status: testRun.status,
      browserUseStatus: testRun.browserUseStatus,
      browserUseTaskId: testRun.browserUseTaskId,
      stepsWithScreenshots: testRun.stepsWithScreenshots,
      recordings,
      analysis: testRun.analysis,
      browserUseOutput: testRun.browserUseOutput,
      scheduledFor: testRun.scheduledFor,
      test: (typeof testRun.test === 'object' && testRun.test && '_id' in testRun.test)
        ? String((testRun.test as any)._id)
        : String(testRun.test as any),
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test run');
  }
};

// Update stopTestRun, pauseTestRun, resumeTestRun to enforce workspace access
export const stopTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    const updated = await stopBrowserUseTask(testRun.browserUseTaskId);

    // After stopping, delete the dedicated browser profile to free resources
    if ((testRun as any).browserUseProfileId) {
      try { await buDeleteBrowserProfile((testRun as any).browserUseProfileId); }
      catch {}
    }

    // Use returned status from SDK update
    let buStatus = (updated as any)?.status || 'stopped';

    testRun.status = 'cancelled'; // Use 'cancelled' for stopped
    testRun.browserUseStatus = buStatus;
    testRun.finishedAt = new Date();
    await testRun.save();

    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
    }
    res.json({
      status: testRun.status,
      browserUseStatus: testRun.browserUseStatus,
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to stop test run');
  }
};

export const pauseTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    const updated = await pauseBrowserUseTask(testRun.browserUseTaskId);

    // Use returned status from SDK update
    let buStatus = (updated as any)?.status || 'paused';

    testRun.status = 'paused';
    testRun.browserUseStatus = buStatus;
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:paused', { testRunId: testRun._id, workspace: String(testRun.workspace) });
    }
    res.json({
      status: testRun.status,
      browserUseStatus: testRun.browserUseStatus,
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to pause test run');
  }
};

export const resumeTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (!testRun.browserUseTaskId) return res.status(400).json({ error: "No Browser Use task ID on this test run" });
    const updated = await resumeBrowserUseTask(testRun.browserUseTaskId);

    // Use returned status from SDK update
    let buStatus = (updated as any)?.status || 'running';

    testRun.status = 'running';
    testRun.browserUseStatus = buStatus;
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:resumed', { testRunId: testRun._id, workspace: String(testRun.workspace) });
    }
    res.json({
      status: testRun.status,
      browserUseStatus: testRun.browserUseStatus,
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to resume test run');
  }
};

export const getChatHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { testId, testRunId, personaId } = req.query;
    if (!testId) {
      return res.status(400).json({ error: "testId is required" });
    }
    
    // Workspace access control (same as chatWithAgent)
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
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    if (!hasAccess) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    
    const messages = await getChatHistoryService({
      testId: testId as string,
      testRunId: testRunId as string | undefined,
      personaId: personaId as string | undefined,
    });
    res.json(messages);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get chat history');
  }
};

// Get total successful test runs count (analytics)
export const getSuccessfulTestRunsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const count = await TestRun.countDocuments({ 
      workspace: req.workspaceId,
      status: 'succeeded', 
      trashed: { $ne: true } 
    });
    
    res.json({ count });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get successful test runs count');
  }
};

// Get total failed test runs count (analytics)
export const getFailedTestRunsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const count = await TestRun.countDocuments({ 
      workspace: req.workspaceId,
      status: 'failed', 
      trashed: { $ne: true } 
    });
    
    res.json({ count });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get failed test runs count');
  }
};

// Get combined test runs counts (analytics) - optimized single endpoint
export const getTestRunsCounts = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const [successfulCount, failedCount] = await Promise.all([
      TestRun.countDocuments({ workspace: req.workspaceId, status: 'succeeded', trashed: { $ne: true } }),
      TestRun.countDocuments({ workspace: req.workspaceId, status: 'failed', trashed: { $ne: true } }),
    ]);

    res.json({ 
      successful: successfulCount,
      failed: failedCount,
      total: successfulCount + failedCount,
    });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test runs counts');
  }
};

export const getTestRunMedia = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "TestRun not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (!testRun.browserUseTaskId) {
      return res.status(400).json({ error: 'No browserUseTaskId for this test run' });
    }
    const mediaData = await getBrowserUseTaskMedia(testRun.browserUseTaskId);
    const recordUrl = (mediaData as any)?.recordUrl as string | undefined;
    const publicShareUrl = (mediaData as any)?.publicShareUrl as string | undefined;

    // If a recording artifact already exists for this test run, assume media is already saved
    const recordingExists = await Artifact.exists({ testRun: testRun._id, type: 'recording' });
    if (recordingExists) {
      return res.json(recordUrl ? [recordUrl] : []);
    }

    const io = req.app.get('io');

    if (recordUrl) {
      const exists = await Artifact.findOne({ testRun: testRun._id, type: 'recording', url: recordUrl });
      if (!exists) {
      try {
        const artifact = await Artifact.create({
          testRun: testRun._id,
          type: 'recording',
            url: recordUrl,
          createdBy: req.user._id,
          source: 'browseruse',
            metadata: publicShareUrl ? { publicShareUrl } : undefined,
        });
        testRun.artifacts.push((artifact as any)._id);
        if (io) io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
      } catch {}
      }
    }

    await testRun.save();

    res.json(recordUrl ? [recordUrl] : []);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test run media');
  }
};

export const restoreTestRunFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const testRun = await TestRun.findById(req.params.id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    testRun.trashed = false;
    // If this run was previously cancelled before starting (no Browser-Use
    // task) ensure it becomes pending again so it can be executed.
    if (!testRun.browserUseTaskId && testRun.status === 'cancelled') {
      testRun.status = 'pending';
      testRun.finishedAt = undefined as any;
    }
    await testRun.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:restored', { testRun, workspace: String(testRun.workspace) });
    }
    res.json({ message: "Test run restored from trash", testRun });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to restore test run from trash');
  }
};

// Get all test runs (non-trashed) accessible to the requesting user's workspace
export const getTestRuns = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Fetch all non-trashed test runs for this workspace
    const testRuns = await TestRun.find({ 
      workspace: req.workspaceId,
      trashed: { $ne: true } 
    })
      .select('_id status browserUseStatus browserUseTaskId scheduledFor persona analysis test stepsWithScreenshots recordings')
      .populate({ path: "persona", select: "name avatarUrl" })
      .populate({ path: "test", select: "name" })
      .lean();

    // Map to response schema (aligned with getTestRun)
    const result = testRuns.map((tr) => {
      const personaName = tr.persona && typeof tr.persona === "object" && "name" in tr.persona ? (tr.persona as any).name : undefined;
      const personaAvatarUrl = tr.persona && typeof tr.persona === "object" && "avatarUrl" in tr.persona ? (tr.persona as any).avatarUrl : undefined;
      return {
        _id: tr._id,
        personaName,
        personaAvatarUrl,
        status: tr.status,
        browserUseStatus: tr.browserUseStatus,
        browserUseTaskId: tr.browserUseTaskId,
        analysis: tr.analysis,
        scheduledFor: tr.scheduledFor,
        test: typeof tr.test === "object" && tr.test && "_id" in tr.test ? String((tr.test as any)._id) : String(tr.test as any),
        testName: typeof tr.test === 'object' && tr.test && 'name' in tr.test ? (tr.test as any).name : undefined,
      };
    });

    // Sort newest first based on Mongo ObjectId timestamp
    const getTs = (id: string) => parseInt(id.substring(0, 8), 16);
    result.sort((a, b) => getTs(b._id.toString()) - getTs(a._id.toString()));

    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test runs');
  }
};

// Get all trashed test runs accessible to the requesting user's workspace
export const getTrashedTestRuns = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Fetch trashed test runs for this workspace and populate persona so
    // clients can immediately display personaName without extra requests.
    const testRuns = await TestRun.find({ 
      workspace: req.workspaceId,
      trashed: true 
    })
      .populate({ path: 'persona', select: 'name avatarUrl' })
      .populate({ path: 'test', select: 'name' })
      .lean();

    // Map to lightweight response structure
    const result = testRuns.map((tr) => {
      const personaName = tr.persona && typeof tr.persona === "object" && "name" in tr.persona ? (tr.persona as any).name : undefined;
      const personaAvatarUrl = tr.persona && typeof tr.persona === "object" && "avatarUrl" in tr.persona ? (tr.persona as any).avatarUrl : undefined;
      const recordings = (tr.artifacts || []).filter((a: any) => a.type === "recording");
      return {
        _id: tr._id,
        personaName,
        personaAvatarUrl,
        status: tr.status,
        browserUseStatus: tr.browserUseStatus,
        browserUseTaskId: tr.browserUseTaskId,
        stepsWithScreenshots: tr.stepsWithScreenshots,
        recordings,
        analysis: tr.analysis,
        browserUseOutput: tr.browserUseOutput,
        scheduledFor: tr.scheduledFor,
        trashed: true,
        test: typeof tr.test === "object" && tr.test && "_id" in tr.test ? String((tr.test as any)._id) : String(tr.test as any),
        testName: typeof tr.test === 'object' && tr.test && 'name' in tr.test ? (tr.test as any).name : undefined,
      } as any; 
    });

    // Sort newest first based on Mongo ObjectId timestamp
    const getTs = (id: string) => parseInt(id.substring(0, 8), 16);
    result.sort((a, b) => getTs(b._id.toString()) - getTs(a._id.toString()));

    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get trashed test runs');
  }
};

// Empty trash - permanently delete all trashed test runs for the user's workspace
export const emptyTestRunTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Fetch trashed test runs for this workspace
    const testRuns = await TestRun.find({ 
      workspace: req.workspaceId,
      trashed: true 
    });

    let deletedCount = 0;
    const io = req.app.get('io');

    for (const testRun of testRuns) {
      // If task is still running, stop it first
      if (testRun.browserUseTaskId) {
        try {
          let status = testRun.browserUseStatus;
          if (!status || status === 'running') {
            const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId);
            if (statusData && typeof statusData === 'object' && 'status' in statusData) {
              // @ts-ignore
              status = statusData.status as string;
            }
          }
          if (status === 'running') {
            await stopBrowserUseTask(testRun.browserUseTaskId);
          }
        } catch {}
      }

      // Delete all artifacts associated with this test run
      const Artifact = (await import('../models/artifact.model')).default;
      await Artifact.deleteMany({ testRun: testRun._id });

      // Delete cached TTS audio for this test run
      try {
        const TTSAudio = (await import('../models/ttsAudio.model')).default;
        const audios = await TTSAudio.find({ testRun: testRun._id });
        for (const audio of audios) {
          try {
            const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
            if (m && m[1]) {
              await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
            }
          } catch (err) {
            console.error('Failed to delete Cloudinary TTS audio:', err);
          }
        }
        await TTSAudio.deleteMany({ testRun: testRun._id });
      } catch (audioErr) {
        console.error('Failed to clean up TTS audio:', audioErr);
      }

      await testRun.deleteOne();
      deletedCount++;
      
      if (io) {
        io.emit('testRun:deleted', { testRunId: testRun._id, workspace: String(testRun.workspace) });
      }
    }

    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('testRun:trashEmptied', { deletedCount, workspace: String(req.workspaceId) });
    }

    res.json({ message: `${deletedCount} test runs permanently deleted from trash`, deletedCount });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to empty test run trash');
  }
};

async function cleanupBrowserUseTask(testRunId: string, io: any) {
  const TestRun = (await import('../models/testrun.model')).default;
  const { getBrowserUseTaskStatus, stopBrowserUseTask } = await import('../services/browseruse.service');

  try {
    const testRun = await TestRun.findById(testRunId);
    if (!testRun || !testRun.browserUseTaskId) return;

    // Stop the browser task
    await stopBrowserUseTask(testRun.browserUseTaskId as string);
    
    
    
    // Verify the task was actually stopped (like stopTestRun does)
    let buStatus = 'stopped';
    try {
      const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId);
      if (statusData && typeof statusData === 'object' && 'status' in statusData) {
        // @ts-ignore
        buStatus = statusData.status as string;
      }
    } catch {}
    
    // Update the test run with the new browser status
    testRun.browserUseStatus = buStatus;
    await testRun.save();

    // In-app notification for stopped test run
    try {
      const { createTestRunStoppedNotification } = await import('../utils/notifications');
      await createTestRunStoppedNotification(String(testRun._id));
    } catch (notifErr) {
      console.error('Failed to create testRunStopped notification (cleanup):', notifErr);
    }

    // Send email (cleanup) notification to test run creator
    // try {
    //   const User = (await import('../models/user.model')).default;
    //   const { sendEmail } = await import('../services/resend.service');
    //   const creator = await User.findById(testRun.createdBy);
    //   if (creator && creator.email) {
    //     const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || 'http://localhost:3000';
    //     const testRunLink = `${FRONTEND_BASE_URL}/testruns/${testRun._id}`;
    //     const testName = (testRun as any).test?.name || testRun._id;
        
    //     // Customize email content based on test run status
    //     let subject: string;
    //     let html: string;
    //     let text: string;
        
    //     if (testRun.status === 'cancelled') {
    //       subject = 'Test run stopped';
    //       html = `<p>Your test run for <strong>${testName}</strong> has been stopped.</p><p>Status: ${testRun.status}</p><p><a href="${testRunLink}">View test run details</a></p>`;
    //       text = `Your test run for ${testName} has been stopped.\nStatus: ${testRun.status}\nView details: ${testRunLink}`;
    //     } else if (testRun.status === 'failed' || testRun.status === 'succeeded') {
    //       subject = 'Test run done';
    //       html = `<p>Your test run for <strong>${testName}</strong> has completed.</p><p>Status: ${testRun.status}</p><p><a href="${testRunLink}">View test run details</a></p>`;
    //       text = `Your test run for ${testName} has completed.\nStatus: ${testRun.status}\nView details: ${testRunLink}`;
    //     } else {
    //       // Fallback for other statuses
    //       subject = 'Test run update';
    //       html = `<p>Your test run for <strong>${testName}</strong> has been updated.</p><p>Status: ${testRun.status}</p><p><a href="${testRunLink}">View test run details</a></p>`;
    //       text = `Your test run for ${testName} has been updated.\nStatus: ${testRun.status}\nView details: ${testRunLink}`;
    //     }
        
    //     await sendEmail({ to: creator.email, subject, html, text });
    //   }
    // } catch (emailErr) {
    //   console.error('Failed to send test run email (cleanup):', emailErr);
    // }

    // Emit stopped event after cleanup
    if (io) io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
    
  } catch (err) {
    console.error('Error in cleanupBrowserUseTask:', err);
  }
}

// Update deleteTestRun to enforce workspace access
export const deleteTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun) return res.status(404).json({ error: "Test run not found" });
    
    const hasAccess = await checkTestRunWorkspaceAccess((testRun as any)._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // If task is still running, stop it first
    if (testRun.browserUseTaskId) {
      try {
        let status = testRun.browserUseStatus;
        if (!status || status === 'running') {
          const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId);
          if (statusData && typeof statusData === 'object' && 'status' in statusData) {
            // @ts-ignore
            status = statusData.status as string;
          }
        }
        if (status === 'running') {
          await stopBrowserUseTask(testRun.browserUseTaskId);
        }
      } catch {}
    }

    // Delete all artifacts associated with this test run
    const Artifact = (await import('../models/artifact.model')).default;
    await Artifact.deleteMany({ testRun: testRun._id });

    // Delete cached TTS audio for this test run
    try {
      const TTSAudio = (await import('../models/ttsAudio.model')).default;
      const audios = await TTSAudio.find({ testRun: testRun._id });
      for (const audio of audios) {
        try {
          const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
          if (m && m[1]) {
            await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
          }
        } catch (err) {
          console.error('Failed to delete Cloudinary TTS audio:', err);
        }
      }
      await TTSAudio.deleteMany({ testRun: testRun._id });
    } catch (audioErr) {
      console.error('Failed to clean up TTS audio:', audioErr);
    }

    await testRun.deleteOne();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:deleted', { testRunId: id, workspace: String(testRun.workspace) });
    }
    res.json({ success: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete test run');
  }
};