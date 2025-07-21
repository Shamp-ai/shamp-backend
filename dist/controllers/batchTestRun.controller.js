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
exports.stopBatchTestRuns = exports.resumeBatchTestRuns = exports.pauseBatchTestRuns = exports.startBatchTestRuns = void 0;
const batchTest_model_1 = __importDefault(require("../models/batchTest.model"));
const testrun_controller_1 = require("./testrun.controller");
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const browseruse_service_1 = require("../services/browseruse.service");
const analysis_service_1 = require("../services/analysis.service");
const permissions_1 = require("../utils/permissions");
const errors_1 = require("../utils/errors");
const startBatchTestRuns = async (req, res) => {
    try {
        const { batchTestId } = req.body;
        if (!batchTestId) {
            return res.status(400).json({ error: 'batchTestId is required.' });
        }
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Fetch BatchTest, project, batchPersona (with personas)
        const batchTest = await batchTest_model_1.default.findById(batchTestId)
            .populate({ path: 'project', populate: { path: 'createdBy' } })
            .populate({ path: 'batchPersona', populate: { path: 'personas' } })
            .populate('testRuns');
        if (!batchTest) {
            return res.status(404).json({ error: 'BatchTest not found' });
        }
        // Workspace check first
        if (batchTest.workspace && batchTest.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const project = batchTest.project;
        const batchPersona = batchTest.batchPersona;
        if (!project || !batchPersona || !Array.isArray(batchPersona.personas)) {
            return res.status(400).json({ error: 'Invalid BatchTest: missing project or batchPersona.personas.' });
        }
        // Check if project creator is in the user's workspace
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // For each persona, start a test run
        const testId = batchTest.test;
        if (!testId) {
            return res.status(400).json({ error: 'BatchTest does not have a test assigned.' });
        }
        const personaIds = batchPersona.personas.map((p) => p._id.toString());
        // Prevent starting a new execution if one is already in progress
        if (batchTest.status === 'running') {
            return res.status(409).json({ error: 'Batch test is already running.' });
        }
        const personasToRun = personaIds; // Always run for all personas in the batch persona
        // Mark batch test as running before spawning child runs
        batchTest.status = 'running';
        await batchTest.save();
        // Real-time notify clients that batch started
        const ioTop = req.app.get('io');
        if (ioTop) {
            ioTop.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'running', workspace: req.workspaceId });
        }
        const io = req.app.get('io');
        const testRunPromises = personasToRun.map((personaId) => (0, testrun_controller_1.runBrowserUseTestRunCore)({ testId: testId.toString(), userId: req.user._id.toString(), personaId, io }));
        const testRuns = await Promise.all(testRunPromises);
        const newRunIds = testRuns.map(tr => tr._id.toString());
        // Combine existing run IDs (objects may be populated docs) with new run IDs
        const normalizeId = (val) => {
            if (!val)
                return null;
            // If value is already a string (ObjectId hex), use as is
            if (typeof val === 'string')
                return val;
            // If it's a Mongoose ObjectId, convert to hex string
            if (val.toHexString && typeof val.toHexString === 'function')
                return val.toHexString();
            // If it's a populated document, use its _id field
            if (typeof val === 'object' && '_id' in val) {
                const inner = val._id;
                if (typeof inner === 'string')
                    return inner;
                if (inner && inner.toHexString)
                    return inner.toHexString();
            }
            // Fallback – stringify
            return String(val);
        };
        const combined = [
            ...(batchTest.testRuns || []).map(normalizeId).filter(Boolean),
            ...testRuns.map(tr => tr._id.toString()),
        ];
        const uniqueStrIds = Array.from(new Set(combined));
        const { default: mongoose } = await Promise.resolve().then(() => __importStar(require('mongoose')));
        batchTest.testRuns = uniqueStrIds.map(id => new mongoose.Types.ObjectId(id));
        await batchTest.save();
        // Re-populate related refs (test, project, batchPersona) after save so
        // the document we emit includes rich objects, not just ids.
        await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);
        // Emit real-time update so clients receive the new testRuns list and rich refs
        if (io) {
            const runIds = (batchTest.testRuns || []).map((id) => typeof id === 'string' ? id : id.toString());
            const payload = {
                ...(batchTest.toObject ? batchTest.toObject() : batchTest),
                testRuns: runIds,
                testruns: runIds, // backward-compat alias
            };
            io.emit('batchTest:updated', { ...payload, workspace: req.workspaceId });
        }
        // If new runs were spawned, kick off background aggregate analysis once they all finish
        if (testRuns.length > 0) {
            (async () => {
                try {
                    let completed = false;
                    while (!completed) {
                        const fresh = await batchTest_model_1.default.findById(batchTest._id).populate('testRuns');
                        if (!fresh)
                            break;
                        const allDone = fresh.testRuns
                            .filter(tr => newRunIds.includes(tr._id.toString()))
                            .every(tr => ['succeeded', 'failed', 'cancelled'].includes(tr.status));
                        if (allDone) {
                            completed = true;
                            const latestAnalysis = await (0, analysis_service_1.analyzeBatchTestOutputs)(String(fresh._id), newRunIds);
                            // Mark batch test as completed
                            fresh.status = 'completed';
                            await fresh.save();
                            // Notification for completion
                            try {
                                const { createBatchTestCompletedNotification } = await Promise.resolve().then(() => __importStar(require('../utils/notifications')));
                                await createBatchTestCompletedNotification(String(fresh._id));
                            }
                            catch (err) {
                                console.error('Failed to create batchTestCompleted notification', err);
                            }
                            // Send email notification for batch test completion
                            try {
                                const User = (await Promise.resolve().then(() => __importStar(require('../models/user.model')))).default;
                                const { sendEmail } = await Promise.resolve().then(() => __importStar(require('../services/resend.service')));
                                // Populate the batch test with test and batchPersona details for email
                                await fresh.populate(['test', 'batchPersona']);
                                const creator = await User.findById(fresh.createdBy);
                                if (creator && creator.email) {
                                    const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || 'http://localhost:3000';
                                    const batchTestLink = `${FRONTEND_BASE_URL}/tests/batch/${fresh._id}`;
                                    const batchTestName = fresh.test?.name || fresh._id;
                                    const batchPersonaName = fresh.batchPersona?.name || 'Unknown';
                                    const subject = 'Batch test completed';
                                    const html = `<p>Your batch test for <strong>${batchTestName}</strong> with persona batch <strong>${batchPersonaName}</strong> has completed.</p><p>Status: ${fresh.status}</p><p><a href="${batchTestLink}">View batch test details</a></p>`;
                                    const text = `Your batch test for ${batchTestName} with persona batch ${batchPersonaName} has completed.\nStatus: ${fresh.status}\nView details: ${batchTestLink}`;
                                    await sendEmail({ to: creator.email, subject, html, text });
                                }
                            }
                            catch (emailErr) {
                                console.error('Failed to send batch test completed email:', emailErr);
                            }
                            const ioGlobal = global.io || null;
                            if (ioGlobal) {
                                ioGlobal.emit('batchTest:analysisUpdated', { _id: fresh._id, latestAnalysis, workspace: req.workspaceId });
                                ioGlobal.emit('batchTest:statusUpdated', { _id: fresh._id, status: 'completed', workspace: req.workspaceId });
                            }
                            break;
                        }
                        await new Promise(r => setTimeout(r, 15000));
                    }
                }
                catch { /* ignore errors in background */ }
            })();
        }
        res.json(batchTest);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to start batch test runs');
    }
};
exports.startBatchTestRuns = startBatchTestRuns;
const pauseBatchTestRuns = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id)
            .populate({ path: 'project', populate: { path: 'createdBy' } })
            .populate('testRuns');
        if (!batchTest) {
            return res.status(404).json({ error: 'BatchTest not found' });
        }
        if (batchTest.workspace && batchTest.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Check if project creator is in the user's workspace
        const project = batchTest.project;
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Pause all running testRuns
        const io = req.app.get('io');
        const affectedTestRuns = [];
        for (const testRunId of batchTest.testRuns) {
            const testRun = await testrun_model_1.default.findById(testRunId);
            if (testRun && testRun.browserUseTaskId && testRun.status === 'running') {
                await (0, browseruse_service_1.pauseBrowserUseTask)(testRun.browserUseTaskId);
                testRun.status = 'paused';
                await testRun.save();
                affectedTestRuns.push(testRun);
                if (io)
                    io.emit('testRun:paused', { testRunId: testRun._id, workspace: req.workspaceId });
            }
        }
        // Update batch test status
        batchTest.status = 'paused';
        await batchTest.save();
        // Re-populate rich refs so clients receive names without a refresh
        await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);
        if (io) {
            io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
            io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'paused', workspace: req.workspaceId });
        }
        res.json({ success: true, testRuns: affectedTestRuns, batchTest });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to pause batch test runs');
    }
};
exports.pauseBatchTestRuns = pauseBatchTestRuns;
const resumeBatchTestRuns = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id)
            .populate({ path: 'project', populate: { path: 'createdBy' } })
            .populate('testRuns');
        if (!batchTest) {
            return res.status(404).json({ error: 'BatchTest not found' });
        }
        if (batchTest.workspace && batchTest.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Check if project creator is in the user's workspace
        const project = batchTest.project;
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Resume all cancelled testRuns
        const io = req.app.get('io');
        const affectedTestRuns = [];
        for (const testRunId of batchTest.testRuns) {
            const testRun = await testrun_model_1.default.findById(testRunId);
            if (testRun && testRun.browserUseTaskId && testRun.status === 'paused') {
                await (0, browseruse_service_1.resumeBrowserUseTask)(testRun.browserUseTaskId);
                testRun.status = 'running';
                await testRun.save();
                affectedTestRuns.push(testRun);
                if (io)
                    io.emit('testRun:resumed', { testRunId: testRun._id, workspace: req.workspaceId });
            }
        }
        // Update batch test status
        batchTest.status = 'running';
        await batchTest.save();
        await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);
        if (io) {
            io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
            io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'running', workspace: req.workspaceId });
        }
        res.json({ success: true, testRuns: affectedTestRuns, batchTest });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to resume batch test runs');
    }
};
exports.resumeBatchTestRuns = resumeBatchTestRuns;
const stopBatchTestRuns = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id)
            .populate({ path: 'project', populate: { path: 'createdBy' } })
            .populate('testRuns');
        if (!batchTest) {
            return res.status(404).json({ error: 'BatchTest not found' });
        }
        if (batchTest.workspace && batchTest.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Check if project creator is in the user's workspace
        const project = batchTest.project;
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Stop all running or cancelled testRuns
        const io = req.app.get('io');
        const affectedTestRuns = [];
        for (const testRunId of batchTest.testRuns) {
            const testRun = await testrun_model_1.default.findById(testRunId);
            if (testRun && testRun.browserUseTaskId && (testRun.status === 'running' || testRun.status === 'paused')) {
                await (0, browseruse_service_1.stopBrowserUseTask)(testRun.browserUseTaskId);
                testRun.status = 'cancelled';
                testRun.finishedAt = new Date();
                await testRun.save();
                affectedTestRuns.push(testRun);
                if (io)
                    io.emit('testRun:stopped', { testRunId: testRun._id, workspace: req.workspaceId });
            }
        }
        // Update batch test status
        batchTest.status = 'stopped';
        await batchTest.save();
        // Re-populate rich refs so clients retain names after stop
        await batchTest.populate(['test', 'project', 'batchPersona', 'testRuns']);
        if (io) {
            io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
            io.emit('batchTest:statusUpdated', { _id: batchTest._id, status: 'stopped', workspace: req.workspaceId });
        }
        res.json({ success: true, testRuns: affectedTestRuns, batchTest });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to stop batch test runs');
    }
};
exports.stopBatchTestRuns = stopBatchTestRuns;
