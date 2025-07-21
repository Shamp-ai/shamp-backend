"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteTestRun = exports.emptyTestRunTrash = exports.getTrashedTestRuns = exports.getTestRuns = exports.restoreTestRunFromTrash = exports.getTestRunMedia = exports.getTestRunsCounts = exports.getFailedTestRunsCount = exports.getSuccessfulTestRunsCount = exports.getChatHistory = exports.resumeTestRun = exports.pauseTestRun = exports.stopTestRun = exports.getTestRun = exports.moveTestRunToTrash = exports.chatWithAgent = exports.startTestRun = void 0;
exports.runBrowserUseTestRunCore = runBrowserUseTestRunCore;
const test_model_1 = __importDefault(require("../models/test.model"));
const project_model_1 = __importDefault(require("../models/project.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const artifact_model_1 = __importDefault(require("../models/artifact.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const agentMemory_service_1 = require("../services/agentMemory.service");
const openai_1 = __importDefault(require("openai"));
const browseruse_service_1 = require("../services/browseruse.service");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
const testrun_prompts_1 = require("../prompts/testrun.prompts");
const chat_prompts_1 = require("../prompts/chat.prompts");
const crypto_1 = require("../utils/crypto");
const permissions_1 = require("../utils/permissions");
const cloudinary_service_1 = require("../services/cloudinary.service");
const openai = new openai_1.default({ apiKey: process.env.OPENAI_API_KEY });
// Core function to start a Browser Use test and handle background polling
async function runBrowserUseTestRunCore({ testId, userId, personaId, io, existingRun, browserViewportWidth, browserViewportHeight, maxAgentSteps, }) {
    // Ensure a fresh browser environment for every run by wiping any stored
    // profile data tied to the API key before the task starts. We ignore
    // errors here so a transient network hiccup doesn't block the test.
    try {
        await (0, browseruse_service_1.deleteBrowserProfileForUser)();
    }
    catch (err) {
        console.warn("Failed to delete Browser-Use profile before run:", err.message);
    }
    // Fetch test, project, persona
    const test = await test_model_1.default.findById(testId);
    if (!test)
        throw new Error("Test not found");
    const project = await project_model_1.default.findById(test.project);
    if (!project)
        throw new Error("Project not found");
    // ----- Billing: ensure workspace has enough credits (20) to start a test run -----
    const workspaceId = test.workspace ? String(test.workspace) : undefined;
    if (!workspaceId)
        throw new Error('Workspace not found for billing');
    try {
        const perm = await (0, autumn_service_1.checkPermission)(workspaceId, {
            featureId: 'credits',
            requiredBalance: 1,
            // Only verifying balance, deduction happens after run completes
        });
        if (!perm.allowed) {
            throw new Error('Insufficient credits to start test run');
        }
    }
    catch (billErr) {
        throw new Error(`Billing check failed: ${billErr?.message || billErr}`);
    }
    // Use the latest persona (first in array), fallback to test.persona for backward compatibility
    let personaToUse = personaId;
    if (!personaToUse) {
        if (Array.isArray(test.personas) && test.personas.length > 0) {
            personaToUse = String(test.personas[0]);
        }
        else if (test.persona) {
            personaToUse = String(test.persona);
        }
    }
    const persona = await persona_model_1.default.findById(personaToUse ? String(personaToUse) : undefined);
    if (!persona)
        throw new Error("Persona not found");
    // Build task string
    let personaDesc = `${persona.name}`;
    if (persona.traits)
        personaDesc += ` (${JSON.stringify(persona.traits)})`;
    if (persona.goals && persona.goals.length)
        personaDesc += `. Goals: ${persona.goals.join(", ")}`;
    if (persona.frustrations && persona.frustrations.length)
        personaDesc += `. Frustrations: ${persona.frustrations.join(", ")}`;
    if (persona.background)
        personaDesc += `. Background: ${persona.background}`;
    if (persona.gender)
        personaDesc += `. Gender: ${persona.gender}`;
    if (persona.preferredDevices && persona.preferredDevices.length)
        personaDesc += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;
    // Allowed domains for Browser-Use security sandbox
    let allowedDomains = [];
    try {
        const urlObj = new URL(project.url);
        allowedDomains.push(urlObj.hostname);
    }
    catch { }
    // Add both auth and payment credentials to secrets
    let secrets = {};
    if (project.authCredentials && Object.keys(project.authCredentials).length) {
        const decryptedAuth = Object.fromEntries(Object.entries(project.authCredentials).map(([k, v]) => {
            try {
                return [k, (0, crypto_1.decrypt)(v)];
            }
            catch {
                return [k, ''];
            }
        }));
        secrets = { ...secrets, ...decryptedAuth };
    }
    if (project.paymentCredentials && Object.keys(project.paymentCredentials).length) {
        const decryptedPayment = Object.fromEntries(Object.entries(project.paymentCredentials).map(([k, v]) => {
            try {
                return [k, (0, crypto_1.decrypt)(v)];
            }
            catch {
                return [k, ''];
            }
        }));
        secrets = { ...secrets, ...decryptedPayment };
    }
    // Use prompt from prompts/testrun.prompts.ts
    const task = (0, testrun_prompts_1.personaTaskPrompt)(personaDesc, project.url, test.description || '');
    const overrideSystemMessage = (0, testrun_prompts_1.overrideSystemMessagePrompt)();
    // Determine Browser-Use tuning parameters (caller override, else from test)
    const vpWidth = typeof browserViewportWidth === 'number' ? browserViewportWidth : test.browserViewportWidth;
    const vpHeight = typeof browserViewportHeight === 'number' ? browserViewportHeight : test.browserViewportHeight;
    const agentSteps = typeof maxAgentSteps === 'number' ? maxAgentSteps : test.maxAgentSteps ?? 50;
    // Start Browser Use task
    let browserUseTask;
    try {
        browserUseTask = await (0, browseruse_service_1.runBrowserUseTask)({
            task,
            overrideSystemMessage,
            browserSettings: { user_data_dir: null },
            secrets,
            allowedDomains,
            browserViewportWidth: vpWidth,
            browserViewportHeight: vpHeight,
            maxAgentSteps: agentSteps,
        });
    }
    catch (err) {
        throw new Error("Failed to start Browser Use task: " + err.message);
    }
    const browserUseTaskId = browserUseTask.id;
    if (!browserUseTaskId) {
        throw new Error("No task ID returned from Browser Use");
    }
    // Fetch Browser Use task status (lightweight)
    let browserUseStatus = 'unknown';
    try {
        const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(browserUseTaskId ?? '');
        if (statusData && statusData.status) {
            browserUseStatus = statusData.status;
        }
    }
    catch (err) {
        browserUseStatus = 'unknown';
    }
    // Create TestRun with status 'pending' or 'running' and browserUseTaskId
    let testRun;
    if (existingRun) {
        // Augment the already-existing scheduled run row
        testRun = existingRun;
        testRun.browserUseTaskId = browserUseTaskId;
        testRun.browserUseStatus = browserUseStatus;
        testRun.status = browserUseStatus === 'finished' ? 'succeeded' : 'running';
        if (!testRun.workspace && test.workspace) {
            testRun.workspace = test.workspace;
        }
        if (!testRun.startedAt)
            testRun.startedAt = new Date();
        await testRun.save();
    }
    else {
        // Immediate (non-scheduled) run – create a new row
        testRun = await testrun_model_1.default.create({
            test: test._id,
            persona: persona._id,
            status: browserUseStatus === 'finished' ? 'succeeded' : 'running',
            artifacts: [],
            createdBy: userId,
            startedAt: new Date(),
            browserUseTaskId,
            browserUseStatus,
            browserUseCreatedAt: new Date(),
            workspace: test.workspace || undefined,
        });
    }
    // Add context memory immediately
    await (0, agentMemory_service_1.addMemory)({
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
const startTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { testId } = req.body;
        if (!testId)
            return res.status(400).json({ error: "testId is required" });
        const test = await test_model_1.default.findById(testId).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test creator is in the user's workspace
        const creator = test.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const io = req.app.get('io');
        const testRun = await runBrowserUseTestRunCore({ testId, userId: req.user._id, io });
        // Attach personaName for immediate UI display
        const personaDoc = await persona_model_1.default.findById(testRun.persona, 'name');
        const testRunPayload = { ...testRun.toObject(), personaName: personaDoc?.name || undefined };
        // Emit Socket.IO event for real-time updates
        if (io) {
            io.emit('testRun:started', { testRun: testRunPayload, workspace: String(testRun.workspace) });
        }
        return res.status(201).json({ testRun: testRunPayload, message: 'Test started. Results will be available when the task is finished.' });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to start test run');
    }
};
exports.startTestRun = startTestRun;
// Background function to poll for task completion and fetch artifacts/output
async function finalizeTestRun(testRunId, test, project, persona, io) {
    const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
    const { addMemory } = await Promise.resolve().then(() => __importStar(require('../services/agentMemory.service')));
    const { analyzeTestRunOutput, analyzeTestOutputs } = await Promise.resolve().then(() => __importStar(require('../services/analysis.service')));
    const { getBrowserUseTask, getBrowserUseTaskScreenshots, getBrowserUseTaskMedia, getBrowserUseTaskStatus, stopBrowserUseTask } = await Promise.resolve().then(() => __importStar(require('../services/browseruse.service')));
    const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
    let testRun = await TestRun.findById(testRunId);
    if (!testRun) {
        return;
    }
    // 1. Initialization: Set status and browserUseStatus to 'running' after first status fetch
    let status = 'unknown';
    try {
        const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId ?? '');
        if (statusData && statusData.status)
            status = statusData.status;
    }
    catch (err) {
        status = 'unknown';
    }
    testRun.status = 'running';
    testRun.browserUseStatus = 'running';
    if (!(await safeSave(testRun)))
        return;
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
            if (statusData && statusData.status)
                status = statusData.status;
        }
        catch (err) {
            status = 'unknown';
        }
        testRun.browserUseStatus = status;
        if (!(await safeSave(testRun)))
            return;
        testRun = await TestRun.findById(testRunId);
        if (!testRun) {
            return;
        }
        // Only fetch screenshots and steps if status is 'running'
        if (status === 'running') {
            // --- Screenshots ---
            let screenshots = [];
            try {
                const screenshotsData = await getBrowserUseTaskScreenshots(testRun.browserUseTaskId ?? '');
                if (Array.isArray(screenshotsData)) {
                    screenshots = screenshotsData;
                }
                else if (screenshotsData && Array.isArray(screenshotsData.screenshots)) {
                    screenshots = screenshotsData.screenshots;
                }
            }
            catch (err) {
                screenshots = [];
            }
            // Save new screenshot artifacts
            for (const url of screenshots) {
                if (!lastScreenshotUrls.has(url)) {
                    try {
                        const artifact = await Artifact.create({
                            testRun: testRun._id,
                            type: "screenshot",
                            url: url ?? '',
                            createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
                            source: "browseruse",
                        });
                        testRun.artifacts.push(artifact._id);
                        if (io)
                            io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
                        lastScreenshotUrls.add(url);
                    }
                    catch (err) { }
                }
            }
            if (!(await safeSave(testRun)))
                return;
            // --- Steps processing ---
            let steps = [];
            try {
                const taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
                if (taskDetails && Array.isArray(taskDetails.steps)) {
                    steps = taskDetails.steps;
                }
            }
            catch { }
            // Fetch existing screenshot artifacts just once to align indexes
            const screenshotsArr = await Artifact.find({ testRun: testRun._id, type: 'screenshot' });
            for (let i = 0; i < steps.length; i++) {
                const step = steps[i];
                const stepHash = JSON.stringify(step);
                if (!lastStepHashes.has(stepHash)) {
                    const screenshotUrl = screenshotsArr[i] ? screenshotsArr[i].url : null;
                    try {
                        const artifact = await Artifact.create({
                            testRun: testRun._id,
                            type: 'step',
                            metadata: step,
                            url: screenshotUrl,
                            createdBy: testRun && testRun.createdBy ? String(testRun.createdBy) : '',
                            source: 'browseruse',
                        });
                        testRun.artifacts.push(artifact._id);
                        if (io)
                            io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
                        lastStepHashes.add(stepHash);
                        // Memory
                        const stepText = step && step.evaluation_previous_goal ? step.evaluation_previous_goal : '';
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
                    }
                    catch { }
                }
                stepsWithScreenshots[i] = {
                    step,
                    screenshot: screenshotsArr[i] ? screenshotsArr[i].url : null,
                };
            }
            testRun.stepsWithScreenshots = stepsWithScreenshots;
            if (!(await safeSave(testRun)))
                return;
        }
        // --- If status is 'finished', analyze output ---
        if (status === 'finished' && !analysisProcessed) {
            let taskDetails = null;
            try {
                taskDetails = await getBrowserUseTask(testRun.browserUseTaskId ?? '');
            }
            catch (err) {
                taskDetails = null;
            }
            if (taskDetails && taskDetails.output) {
                // Add result memory
                if (!resultMemoryAdded) {
                    await addMemory({
                        testId: test && test._id ? String(test._id) : '',
                        testRunId: testRun && testRun._id ? String(testRun._id) : '',
                        personaId: persona && persona._id ? String(persona._id) : '',
                        text: typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output),
                        type: 'result',
                        timestamp: new Date(),
                    });
                    resultMemoryAdded = true;
                }
                // Persist raw output
                testRun.browserUseOutput = typeof taskDetails.output === 'string'
                    ? taskDetails.output
                    : JSON.stringify(taskDetails.output);
                // Analyze
                const stepArtifacts = await Artifact.find({ testRun: testRun._id, type: 'step' });
                const personaContext = buildPersonaContext(persona);
                const stepsWithContext = stepArtifacts.map(artifact => ({
                    evaluation_previous_goal: artifact.metadata && artifact.metadata.evaluation_previous_goal ? artifact.metadata.evaluation_previous_goal : ''
                }));
                const analysis = await analyzeTestRunOutput(typeof taskDetails.output === 'string' ? taskDetails.output : JSON.stringify(taskDetails.output), personaContext, stepsWithContext);
                testRun.analysis = analysis;
                // --- Persist issues in dedicated RunIssues collection (only if there are actual issues) ---
                const RunIssues = (await Promise.resolve().then(() => __importStar(require('../models/issue.model')))).default;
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
                            testName: test && typeof test === 'object' && 'name' in test ? test.name : undefined,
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
                }
                catch (dupErr) {
                    if (dupErr && dupErr.code === 11000) {
                        /* duplicate key (testRun already stored) – ignore */
                    }
                    else {
                        throw dupErr;
                    }
                }
                // Set status based on analysis.success if present
                if (analysis && typeof analysis.success === 'string') {
                    if (analysis.success === 'yes') {
                        testRun.status = 'succeeded';
                    }
                    else if (analysis.success === 'no' || analysis.success === 'partial') {
                        testRun.status = 'failed';
                    }
                    testRun.finishedAt = new Date();
                    if (io)
                        io.emit('testRun:finished', { testRunId: testRun._id, workspace: String(testRun.workspace) });
                }
                if (!(await safeSave(testRun)))
                    return;
                // After saving the individual analysis, trigger an aggregate analysis for the whole test
                try {
                    const aggregateResult = await analyzeTestOutputs(String(test._id));
                    // Notify front-end that aggregate analysis has been updated (light payload)
                    if (io && test && test._id) {
                        io.emit('test:aggregateAnalysisUpdated', { _id: String(test._id), latestAnalysis: aggregateResult });
                    }
                }
                catch (err) {
                    console.error('Aggregate analysis error:', err);
                }
                analysisProcessed = true;
                // ----- Billing: deduct credits equal to number of steps (1 credit per step) -----
                try {
                    const stepsCount = Array.isArray(testRun.stepsWithScreenshots) ? testRun.stepsWithScreenshots.length : 0;
                    if (stepsCount > 0 && testRun.workspace) {
                        await (0, autumn_service_1.trackUsage)({
                            workspaceId: String(testRun.workspace),
                            featureId: 'credits',
                            value: stepsCount,
                            idempotencyKey: `testrun_${testRun._id}`,
                        });
                    }
                }
                catch (creditErr) {
                    console.error('Autumn trackUsage error (test run steps):', creditErr);
                }
                // Call cleanup function to stop browser task and emit events
                if (testRun.browserUseTaskId) {
                    await cleanupBrowserUseTask(testRunId, io);
                }
                if (io && test) {
                    // Re-fetch the updated test so it includes the newly saved analysis array
                    try {
                        const UpdatedTestModel = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
                        const freshTest = await UpdatedTestModel.findById(test._id);
                        if (io && freshTest) {
                            io.emit('test:updated', freshTest);
                        }
                    }
                    catch {
                        if (io)
                            io.emit('test:updated', test);
                    }
                }
                // Stop polling after cleanup
                polling = false;
                break;
            }
            else {
                // No output to analyze: treat as cancelled
                testRun.status = 'cancelled';
                testRun.finishedAt = new Date();
                if (!(await safeSave(testRun)))
                    return;
                if (io)
                    io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
                polling = false;
                break;
            }
        }
        // --- If status is 'stopped', save recordings and break ---
        if (status === 'stopped') {
            // Recording saving has been deprecated – we no longer persist or emit recording artifacts
            testRun.browserUseStatus = 'stopped';
            if (!(await safeSave(testRun)))
                return;
            if (io)
                io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
            polling = false;
            break;
        }
        // Wait before next poll
        await new Promise(resolve => setTimeout(resolve, pollInterval));
    }
}
async function safeSave(run) {
    try {
        await run.save();
    }
    catch (err) {
        if (err?.name === 'DocumentNotFoundError') {
            return false;
        }
        throw err;
    }
    return true;
}
const chatWithAgent = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // ----- Billing: feature-flag check for chat with persona (boolean) -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'chat_persona', // boolean feature – no balance deduction
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Chat with persona feature not available on current plan', code: perm.code });
            }
        }
        catch (billErr) {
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
            const testRun = await testrun_model_1.default.findById(testRunId).populate({
                path: 'test',
                populate: { path: 'persona createdBy' }
            });
            if (!testRun)
                return res.status(404).json({ error: "TestRun not found" });
            test = testRun.test;
            if (!test || typeof test !== 'object' || !('description' in test) || !('persona' in test)) {
                return res.status(500).json({ error: "TestRun.test is not populated correctly." });
            }
            persona = test.persona;
            if (!persona || typeof persona !== 'object' || !('name' in persona)) {
                return res.status(500).json({ error: "TestRun.test.persona is not populated correctly." });
            }
            const personaAny = persona;
            personaName = typeof personaAny.name === 'string' ? personaAny.name : 'the persona';
            personaTraits = personaAny.traits ? (typeof personaAny.traits === 'string' ? personaAny.traits : JSON.stringify(personaAny.traits)) : '';
            testDescription = typeof test.description === 'string' ? test.description : '';
            personaId = personaAny._id ? personaAny._id.toString() : '';
            effectiveTestId = test._id.toString();
            // Workspace access check
            const creator = test.createdBy;
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
            if (!hasAccess) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        }
        else {
            // Chat about the whole test (aggregate)
            test = await test_model_1.default.findById(testId).populate('persona createdBy');
            if (!test)
                return res.status(404).json({ error: "Test not found" });
            persona = test.persona;
            if (!persona || typeof persona !== 'object' || !('name' in persona)) {
                return res.status(500).json({ error: "Test.persona is not populated correctly." });
            }
            const personaAny = persona;
            personaName = typeof personaAny.name === 'string' ? personaAny.name : 'the persona';
            personaTraits = personaAny.traits ? (typeof personaAny.traits === 'string' ? personaAny.traits : JSON.stringify(personaAny.traits)) : '';
            testDescription = typeof test.description === 'string' ? test.description : '';
            personaId = personaAny._id ? personaAny._id.toString() : '';
            // Workspace access check
            const creator = test.createdBy;
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
            if (!hasAccess) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        }
        // Save user message
        await (0, agentMemory_service_1.addChatMessage)({ testId: effectiveTestId, testRunId, personaId, text: message, role: 'user' });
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
        const memories = await (0, agentMemory_service_1.searchMemories)({
            testId: effectiveTestId,
            testRunId,
            query: message,
            topK: 5
        });
        // Build prompt
        const contextLine = testRunId
            ? `You are chatting about a specific test run.`
            : `You are chatting about the overall test, which may include multiple runs.`;
        const prompt = (0, chat_prompts_1.chatAgentPrompt)(contextLine, personaName, personaTraits, testDescription, memories.map(m => ({ text: m.text })), message);
        // Get LLM response
        const completion = await openai.chat.completions.create({
            model: 'gpt-4o',
            messages: [{ role: 'system', content: prompt }],
            max_tokens: 300,
        });
        const agentResponse = completion.choices[0].message.content || '';
        // Save agent response
        await (0, agentMemory_service_1.addChatMessage)({ testId: effectiveTestId, testRunId, personaId, text: agentResponse, role: 'agent' });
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to chat with agent');
    }
};
exports.chatWithAgent = chatWithAgent;
// Move a test run to trash (soft delete)
const moveTestRunToTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const testRun = await testrun_model_1.default.findById(req.params.id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // If the run is still executing, stop the Browser-Use task first so it
        // doesn't keep running in the background while the row is hidden.
        if (testRun.browserUseTaskId) {
            try {
                let status = testRun.browserUseStatus;
                if (!status || status === 'running') {
                    const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
                    if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                        // @ts-ignore
                        status = statusData.status;
                    }
                }
                if (status === 'running') {
                    await (0, browseruse_service_1.stopBrowserUseTask)(testRun.browserUseTaskId);
                    // Reflect locally so UI shows it as cancelled if fetched later
                    testRun.status = 'cancelled';
                    testRun.browserUseStatus = 'stopped';
                    testRun.finishedAt = new Date();
                }
            }
            catch { }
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to move test run to trash');
    }
};
exports.moveTestRunToTrash = moveTestRunToTrash;
// Helper to build persona context string
function buildPersonaContext(persona) {
    let context = `${persona.name}`;
    if (persona.traits)
        context += ` (${JSON.stringify(persona.traits)})`;
    if (persona.goals && persona.goals.length)
        context += `. Goals: ${persona.goals.join(", ")}`;
    if (persona.frustrations && persona.frustrations.length)
        context += `. Frustrations: ${persona.frustrations.join(", ")}`;
    if (persona.background)
        context += `. Background: ${persona.background}`;
    if (persona.gender)
        context += `. Gender: ${persona.gender}`;
    if (persona.preferredDevices && persona.preferredDevices.length)
        context += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;
    return context;
}
// Polling endpoint to get the latest TestRun, artifacts, and analysis
const getTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id).populate({ path: 'test persona artifacts', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "TestRun not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Only return the requested fields
        const personaName = testRun.persona && typeof testRun.persona === 'object' && 'name' in testRun.persona ? testRun.persona.name : undefined;
        const personaAvatarUrl = testRun.persona && typeof testRun.persona === 'object' && 'avatarUrl' in testRun.persona ? testRun.persona.avatarUrl : undefined;
        const recordings = (testRun.artifacts || []).filter((a) => a.type === 'recording');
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
                ? String(testRun.test._id)
                : String(testRun.test),
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test run');
    }
};
exports.getTestRun = getTestRun;
// Update stopTestRun, pauseTestRun, resumeTestRun to enforce workspace access
const stopTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!testRun.browserUseTaskId)
            return res.status(400).json({ error: "No Browser Use task ID on this test run" });
        await (0, browseruse_service_1.stopBrowserUseTask)(testRun.browserUseTaskId);
        // Fetch latest Browser-Use status after stopping
        let buStatus = 'stopped';
        try {
            const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
            if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                // @ts-ignore
                buStatus = statusData.status;
            }
        }
        catch { }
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to stop test run');
    }
};
exports.stopTestRun = stopTestRun;
const pauseTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!testRun.browserUseTaskId)
            return res.status(400).json({ error: "No Browser Use task ID on this test run" });
        await (0, browseruse_service_1.pauseBrowserUseTask)(testRun.browserUseTaskId);
        // Fetch latest Browser-Use status after pausing
        let buStatus = 'paused';
        try {
            const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
            if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                // @ts-ignore
                buStatus = statusData.status;
            }
        }
        catch { }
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to pause test run');
    }
};
exports.pauseTestRun = pauseTestRun;
const resumeTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!testRun.browserUseTaskId)
            return res.status(400).json({ error: "No Browser Use task ID on this test run" });
        await (0, browseruse_service_1.resumeBrowserUseTask)(testRun.browserUseTaskId);
        // Fetch current Browser-Use status after resume
        let buStatus = 'running';
        try {
            const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
            if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                // @ts-ignore
                buStatus = statusData.status;
            }
        }
        catch { }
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to resume test run');
    }
};
exports.resumeTestRun = resumeTestRun;
const getChatHistory = async (req, res) => {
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
            const testRun = await testrun_model_1.default.findById(testRunId).populate({
                path: 'test',
                populate: { path: 'createdBy' }
            });
            if (!testRun)
                return res.status(404).json({ error: "TestRun not found" });
            test = testRun.test;
        }
        else {
            test = await test_model_1.default.findById(testId).populate('createdBy');
            if (!test)
                return res.status(404).json({ error: "Test not found" });
        }
        const creator = test.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const messages = await (0, agentMemory_service_1.getChatHistory)({
            testId: testId,
            testRunId: testRunId,
            personaId: personaId,
        });
        res.json(messages);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get chat history');
    }
};
exports.getChatHistory = getChatHistory;
// Get total successful test runs count (analytics)
const getSuccessfulTestRunsCount = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const count = await testrun_model_1.default.countDocuments({
            workspace: req.workspaceId,
            status: 'succeeded',
            trashed: { $ne: true }
        });
        res.json({ count });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get successful test runs count');
    }
};
exports.getSuccessfulTestRunsCount = getSuccessfulTestRunsCount;
// Get total failed test runs count (analytics)
const getFailedTestRunsCount = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const count = await testrun_model_1.default.countDocuments({
            workspace: req.workspaceId,
            status: 'failed',
            trashed: { $ne: true }
        });
        res.json({ count });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get failed test runs count');
    }
};
exports.getFailedTestRunsCount = getFailedTestRunsCount;
// Get combined test runs counts (analytics) - optimized single endpoint
const getTestRunsCounts = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const [successfulCount, failedCount] = await Promise.all([
            testrun_model_1.default.countDocuments({ workspace: req.workspaceId, status: 'succeeded', trashed: { $ne: true } }),
            testrun_model_1.default.countDocuments({ workspace: req.workspaceId, status: 'failed', trashed: { $ne: true } }),
        ]);
        res.json({
            successful: successfulCount,
            failed: failedCount,
            total: successfulCount + failedCount,
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test runs counts');
    }
};
exports.getTestRunsCounts = getTestRunsCounts;
const getTestRunMedia = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id);
        if (!testRun)
            return res.status(404).json({ error: "TestRun not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (!testRun.browserUseTaskId) {
            return res.status(400).json({ error: 'No browserUseTaskId for this test run' });
        }
        const mediaData = await (0, browseruse_service_1.getBrowserUseTaskMedia)(testRun.browserUseTaskId);
        // Normalize media array
        let mediaArr = [];
        if (Array.isArray(mediaData))
            mediaArr = mediaData;
        else if (mediaData && Array.isArray(mediaData.media))
            mediaArr = mediaData.media;
        else if (mediaData && Array.isArray(mediaData.recordings))
            mediaArr = mediaData.recordings;
        // If a recording artifact already exists for this test run, assume media is already saved
        const recordingExists = await artifact_model_1.default.exists({ testRun: testRun._id, type: 'recording' });
        if (recordingExists) {
            return res.json(mediaArr);
        }
        const io = req.app.get('io');
        for (const url of mediaArr) {
            // avoid duplicates
            const exists = await artifact_model_1.default.findOne({ testRun: testRun._id, type: 'recording', url });
            if (exists)
                continue;
            try {
                const artifact = await artifact_model_1.default.create({
                    testRun: testRun._id,
                    type: 'recording',
                    url,
                    createdBy: req.user._id,
                    source: 'browseruse',
                });
                testRun.artifacts.push(artifact._id);
                if (io)
                    io.emit('testRun:artifact', { testRunId: testRun._id, artifact, workspace: String(testRun.workspace) });
            }
            catch { }
        }
        await testRun.save();
        res.json(mediaArr);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test run media');
    }
};
exports.getTestRunMedia = getTestRunMedia;
const restoreTestRunFromTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const testRun = await testrun_model_1.default.findById(req.params.id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        testRun.trashed = false;
        // If this run was previously cancelled before starting (no Browser-Use
        // task) ensure it becomes pending again so it can be executed.
        if (!testRun.browserUseTaskId && testRun.status === 'cancelled') {
            testRun.status = 'pending';
            testRun.finishedAt = undefined;
        }
        await testRun.save();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('testRun:restored', { testRun, workspace: String(testRun.workspace) });
        }
        res.json({ message: "Test run restored from trash", testRun });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to restore test run from trash');
    }
};
exports.restoreTestRunFromTrash = restoreTestRunFromTrash;
// Get all test runs (non-trashed) accessible to the requesting user's workspace
const getTestRuns = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Fetch all non-trashed test runs for this workspace
        const testRuns = await testrun_model_1.default.find({
            workspace: req.workspaceId,
            trashed: { $ne: true }
        })
            .select('_id status browserUseStatus browserUseTaskId scheduledFor persona analysis test stepsWithScreenshots recordings')
            .populate({ path: "persona", select: "name avatarUrl" })
            .lean();
        // Map to response schema (aligned with getTestRun)
        const result = testRuns.map((tr) => {
            const personaName = tr.persona && typeof tr.persona === "object" && "name" in tr.persona ? tr.persona.name : undefined;
            const personaAvatarUrl = tr.persona && typeof tr.persona === "object" && "avatarUrl" in tr.persona ? tr.persona.avatarUrl : undefined;
            return {
                _id: tr._id,
                personaName,
                personaAvatarUrl,
                status: tr.status,
                browserUseStatus: tr.browserUseStatus,
                browserUseTaskId: tr.browserUseTaskId,
                analysis: tr.analysis,
                scheduledFor: tr.scheduledFor,
                test: typeof tr.test === "object" && tr.test && "_id" in tr.test ? String(tr.test._id) : String(tr.test),
            };
        });
        // Sort newest first based on Mongo ObjectId timestamp
        const getTs = (id) => parseInt(id.substring(0, 8), 16);
        result.sort((a, b) => getTs(b._id.toString()) - getTs(a._id.toString()));
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test runs');
    }
};
exports.getTestRuns = getTestRuns;
// Get all trashed test runs accessible to the requesting user's workspace
const getTrashedTestRuns = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Fetch trashed test runs for this workspace and populate persona so
        // clients can immediately display personaName without extra requests.
        const testRuns = await testrun_model_1.default.find({
            workspace: req.workspaceId,
            trashed: true
        })
            .populate({ path: 'persona', select: 'name avatarUrl' })
            .lean();
        // Map to lightweight response structure
        const result = testRuns.map((tr) => {
            const personaName = tr.persona && typeof tr.persona === "object" && "name" in tr.persona ? tr.persona.name : undefined;
            const personaAvatarUrl = tr.persona && typeof tr.persona === "object" && "avatarUrl" in tr.persona ? tr.persona.avatarUrl : undefined;
            const recordings = (tr.artifacts || []).filter((a) => a.type === "recording");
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
                test: typeof tr.test === "object" && tr.test && "_id" in tr.test ? String(tr.test._id) : String(tr.test),
            };
        });
        // Sort newest first based on Mongo ObjectId timestamp
        const getTs = (id) => parseInt(id.substring(0, 8), 16);
        result.sort((a, b) => getTs(b._id.toString()) - getTs(a._id.toString()));
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get trashed test runs');
    }
};
exports.getTrashedTestRuns = getTrashedTestRuns;
// Empty trash - permanently delete all trashed test runs for the user's workspace
const emptyTestRunTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Fetch trashed test runs for this workspace
        const testRuns = await testrun_model_1.default.find({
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
                        const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
                        if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                            // @ts-ignore
                            status = statusData.status;
                        }
                    }
                    if (status === 'running') {
                        await (0, browseruse_service_1.stopBrowserUseTask)(testRun.browserUseTaskId);
                    }
                }
                catch { }
            }
            // Delete all artifacts associated with this test run
            const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
            await Artifact.deleteMany({ testRun: testRun._id });
            // Delete cached TTS audio for this test run
            try {
                const TTSAudio = (await Promise.resolve().then(() => __importStar(require('../models/ttsAudio.model')))).default;
                const audios = await TTSAudio.find({ testRun: testRun._id });
                for (const audio of audios) {
                    try {
                        const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                        if (m && m[1]) {
                            await cloudinary_service_1.CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                        }
                    }
                    catch (err) {
                        console.error('Failed to delete Cloudinary TTS audio:', err);
                    }
                }
                await TTSAudio.deleteMany({ testRun: testRun._id });
            }
            catch (audioErr) {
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to empty test run trash');
    }
};
exports.emptyTestRunTrash = emptyTestRunTrash;
async function cleanupBrowserUseTask(testRunId, io) {
    const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
    const { getBrowserUseTaskStatus, stopBrowserUseTask } = await Promise.resolve().then(() => __importStar(require('../services/browseruse.service')));
    try {
        const testRun = await TestRun.findById(testRunId);
        if (!testRun || !testRun.browserUseTaskId)
            return;
        // Stop the browser task
        await stopBrowserUseTask(testRun.browserUseTaskId);
        // Verify the task was actually stopped (like stopTestRun does)
        let buStatus = 'stopped';
        try {
            const statusData = await getBrowserUseTaskStatus(testRun.browserUseTaskId);
            if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                // @ts-ignore
                buStatus = statusData.status;
            }
        }
        catch { }
        // Update the test run with the new browser status
        testRun.browserUseStatus = buStatus;
        await testRun.save();
        // In-app notification for stopped test run
        try {
            const { createTestRunStoppedNotification } = await Promise.resolve().then(() => __importStar(require('../utils/notifications')));
            await createTestRunStoppedNotification(String(testRun._id));
        }
        catch (notifErr) {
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
        if (io)
            io.emit('testRun:stopped', { testRunId: testRun._id, workspace: String(testRun.workspace) });
    }
    catch (err) {
        console.error('Error in cleanupBrowserUseTask:', err);
    }
}
// Update deleteTestRun to enforce workspace access
const deleteTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!testRun)
            return res.status(404).json({ error: "Test run not found" });
        const hasAccess = await (0, permissions_1.checkTestRunWorkspaceAccess)(testRun._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // If task is still running, stop it first
        if (testRun.browserUseTaskId) {
            try {
                let status = testRun.browserUseStatus;
                if (!status || status === 'running') {
                    const statusData = await (0, browseruse_service_1.getBrowserUseTaskStatus)(testRun.browserUseTaskId);
                    if (statusData && typeof statusData === 'object' && 'status' in statusData) {
                        // @ts-ignore
                        status = statusData.status;
                    }
                }
                if (status === 'running') {
                    await (0, browseruse_service_1.stopBrowserUseTask)(testRun.browserUseTaskId);
                }
            }
            catch { }
        }
        // Delete all artifacts associated with this test run
        const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
        await Artifact.deleteMany({ testRun: testRun._id });
        // Delete cached TTS audio for this test run
        try {
            const TTSAudio = (await Promise.resolve().then(() => __importStar(require('../models/ttsAudio.model')))).default;
            const audios = await TTSAudio.find({ testRun: testRun._id });
            for (const audio of audios) {
                try {
                    const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                    if (m && m[1]) {
                        await cloudinary_service_1.CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                    }
                }
                catch (err) {
                    console.error('Failed to delete Cloudinary TTS audio:', err);
                }
            }
            await TTSAudio.deleteMany({ testRun: testRun._id });
        }
        catch (audioErr) {
            console.error('Failed to clean up TTS audio:', audioErr);
        }
        await testRun.deleteOne();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('testRun:deleted', { testRunId: id, workspace: String(testRun.workspace) });
        }
        res.json({ success: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete test run');
    }
};
exports.deleteTestRun = deleteTestRun;
