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
exports.emptyBatchTestTrash = exports.getTrashedBatchTests = exports.getTestRunsForBatchTest = exports.duplicateBatchTest = exports.getBatchTestAnalysisHistory = exports.deleteBatchTest = exports.restoreBatchTestFromTrash = exports.moveBatchTestToTrash = exports.updateBatchTest = exports.getBatchTestById = exports.getAllBatchTests = exports.createBatchTest = void 0;
const batchTest_model_1 = __importDefault(require("../models/batchTest.model"));
const project_model_1 = __importDefault(require("../models/project.model"));
const batchPersona_model_1 = __importDefault(require("../models/batchPersona.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const cloudinary_service_1 = require("../services/cloudinary.service");
const elevenlabs_service_1 = require("../services/elevenlabs.service");
const persona_model_1 = __importDefault(require("../models/persona.model"));
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
const createBatchTest = async (req, res) => {
    try {
        const { project, batchPersona, test } = req.body;
        if (!project || !batchPersona || !test) {
            return res.status(400).json({ error: 'project, batchPersona, and test are required.' });
        }
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // ----- Billing: feature-flag check for batch test creation (boolean) -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'batch_tests', // boolean feature – no balance deduction
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Batch test creation feature not available on current plan', code: perm.code });
            }
        }
        catch (billErr) {
            console.error('Billing check failed (createBatchTest):', billErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        // Fetch project and batchPersona
        const projectDoc = await project_model_1.default.findById(project).populate('createdBy');
        if (!projectDoc) {
            return res.status(404).json({ error: 'Project not found' });
        }
        const batchPersonaDoc = await batchPersona_model_1.default.findById(batchPersona);
        if (!batchPersonaDoc) {
            return res.status(404).json({ error: 'BatchPersona not found' });
        }
        // Check if project creator is in the user's workspace
        const creator = projectDoc.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const batchTest = await batchTest_model_1.default.create({
            project,
            batchPersona,
            test,
            testRuns: [],
            createdBy: req.user._id,
            workspace: req.workspaceId,
        });
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchTest:created', { ...batchTest.toObject(), workspace: req.workspaceId });
        }
        res.status(201).json(batchTest);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create batch test');
    }
};
exports.createBatchTest = createBatchTest;
const getAllBatchTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Get all projects for this workspace
        const workspaceProjects = await (0, permissions_1.getWorkspaceProjects)(req.workspaceId);
        const projectIds = workspaceProjects.map(p => p._id);
        // Find all non-trashed batch tests for these projects
        const batchTests = await batchTest_model_1.default.find({ project: { $in: projectIds }, trashed: { $ne: true } })
            .sort({ updatedAt: -1, createdAt: -1 })
            .populate('project')
            .populate('test')
            .populate('batchPersona')
            .populate({
            path: 'testRuns',
            select: 'status',
            match: { trashed: { $ne: true } } // Only populate non-trashed test runs
        });
        const formatted = batchTests.map(bt => {
            // Filter out any null entries from the populate match filter
            let runArray = Array.isArray(bt.testRuns) ? bt.testRuns.filter(r => r !== null) : [];
            // Ensure unique test run ids to avoid double-counting
            const toKey = (r) => typeof r === 'string' ? r : (r && r._id ? r._id.toString() : String(r));
            runArray = runArray.filter((run, idx, self) => idx === self.findIndex(r => toKey(r) === toKey(run)));
            const successfulRuns = runArray.filter(r => r.status === 'succeeded' || r.status === 'success').length;
            const failedRuns = runArray.filter(r => r.status === 'failed' || r.status === 'error').length;
            return {
                _id: bt._id,
                project: {
                    _id: bt.project?._id,
                    name: bt.project?.name,
                },
                test: {
                    _id: bt.test?._id,
                    name: bt.test?.name,
                    description: bt.test?.description,
                },
                batchPersona: bt.batchPersona && typeof bt.batchPersona === 'object'
                    ? { _id: bt.batchPersona._id, name: bt.batchPersona.name }
                    : bt.batchPersona,
                testrunsCount: runArray.length,
                successfulRuns,
                failedRuns,
                status: bt.status,
            };
        });
        res.json(formatted);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get all batch tests');
    }
};
exports.getAllBatchTests = getAllBatchTests;
const getBatchTestById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id)
            .populate('project')
            .populate('test')
            .populate('batchPersona')
            .populate({
            path: 'testRuns',
            populate: { path: 'persona artifacts' },
            match: { trashed: { $ne: true } } // Only populate non-trashed test runs
        });
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
        // Workspace check first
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
        // Filter out any null entries from the populate match filter and return only testrun ids
        const runsArray = Array.isArray(batchTest.testRuns) ? batchTest.testRuns.filter(r => r !== null) : [];
        const runIds = runsArray.map(tr => tr._id);
        const successfulRuns = runsArray.filter(r => r.status === 'succeeded' || r.status === 'success' || r.status === 'succeeded').length;
        const failedRuns = runsArray.filter(r => r.status === 'failed' || r.status === 'error' || r.status === 'failed').length;
        const analysisSorted = Array.isArray(batchTest.analysis)
            ? [...batchTest.analysis].sort((a, b) => {
                const d1 = new Date(a.createdAt).getTime();
                const d2 = new Date(b.createdAt).getTime();
                return d2 - d1;
            })
            : batchTest.analysis;
        res.json({
            _id: batchTest._id,
            project: {
                _id: batchTest.project?._id,
                name: batchTest.project?.name,
            },
            test: {
                _id: batchTest.test?._id,
                name: batchTest.test?.name,
                description: batchTest.test?.description,
            },
            testruns: runIds,
            successfulRuns,
            failedRuns,
            analysis: analysisSorted,
            status: batchTest.status,
            batchPersona: batchTest.batchPersona && typeof batchTest.batchPersona === 'object'
                ? { _id: batchTest.batchPersona._id,
                    name: batchTest.batchPersona.name }
                : String(batchTest.batchPersona),
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get batch test by ID');
    }
};
exports.getBatchTestById = getBatchTestById;
const updateBatchTest = async (req, res) => {
    try {
        const { id } = req.params;
        const { batchPersona, test } = req.body;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id).populate('project');
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
        // Workspace check first when workspace field exists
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
        if (batchPersona !== undefined)
            batchTest.batchPersona = batchPersona;
        if (test !== undefined)
            batchTest.test = test;
        await batchTest.save();
        await batchTest.populate('project');
        await batchTest.populate('batchPersona');
        await batchTest.populate('testRuns');
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
        }
        res.json(batchTest);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update batch test');
    }
};
exports.updateBatchTest = updateBatchTest;
const moveBatchTestToTrash = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id).populate('project');
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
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
        batchTest.trashed = true;
        await batchTest.save();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchTest:trashed', { ...batchTest.toObject(), workspace: req.workspaceId });
        }
        res.json({ message: 'BatchTest moved to trash', batchTest });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to move batch test to trash');
    }
};
exports.moveBatchTestToTrash = moveBatchTestToTrash;
const restoreBatchTestFromTrash = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id).populate('project');
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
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
        batchTest.trashed = false;
        await batchTest.save();
        // Emit real-time update
        const io = req.app.get('io');
        if (io)
            io.emit('batchTest:updated', { ...batchTest.toObject(), workspace: req.workspaceId });
        res.json({ message: 'BatchTest restored', batchTest });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to restore batch test from trash');
    }
};
exports.restoreBatchTestFromTrash = restoreBatchTestFromTrash;
const deleteBatchTest = async (req, res) => {
    try {
        const { id } = req.params;
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const batchTest = await batchTest_model_1.default.findById(id).populate('project');
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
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
        const deleteTestRuns = req.query.deleteTestRuns === 'true';
        if (deleteTestRuns) {
            // Delete all test runs and artifacts associated with this batch test
            const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
            const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
            const testRuns = await TestRun.find({ _id: { $in: batchTest.testRuns } });
            for (const testRun of testRuns) {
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
                                try {
                                    const personaDoc = await persona_model_1.default.findById(audio.persona);
                                    if (personaDoc?.elevenLabsVoiceId)
                                        await (0, elevenlabs_service_1.deleteVoice)(personaDoc.elevenLabsVoiceId);
                                }
                                catch { }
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
            }
        }
        await batchTest.deleteOne();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchTest:deleted', { _id: id, workspace: req.workspaceId });
        }
        res.json({ success: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete batch test');
    }
};
exports.deleteBatchTest = deleteBatchTest;
const getBatchTestAnalysisHistory = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        const batchTest = await batchTest_model_1.default.findById(id).populate('project');
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
        // Check if project creator is in the user's workspace
        const project = batchTest.project;
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const analysisHistory = Array.isArray(batchTest.analysis) ? batchTest.analysis : [];
        res.json(analysisHistory);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get batch test analysis history');
    }
};
exports.getBatchTestAnalysisHistory = getBatchTestAnalysisHistory;
// Duplicate a batch test (clone project, batchPersona, test)
const duplicateBatchTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Find original batch test
        const original = await batchTest_model_1.default.findById(req.params.id).populate('project');
        if (!original)
            return res.status(404).json({ error: 'BatchTest not found' });
        // Check if project creator is in the user's workspace
        const project = original.project;
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Create duplicate (no testRuns yet)
        const duplicated = await batchTest_model_1.default.create({
            project: original.project,
            batchPersona: original.batchPersona,
            test: original.test,
            testRuns: [],
            createdBy: req.user._id,
            workspace: req.workspaceId,
        });
        // Emit realtime event
        const io = req.app.get('io');
        if (io)
            io.emit('batchTest:created', { ...duplicated.toObject(), workspace: req.workspaceId });
        res.status(201).json(duplicated);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to duplicate batch test');
    }
};
exports.duplicateBatchTest = duplicateBatchTest;
// Get all test runs for a given Batch Test (non-trashed only)
const getTestRunsForBatchTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        // Fetch batch test and ensure it exists
        const batchTest = await batchTest_model_1.default.findById(id)
            .populate({ path: 'project', populate: { path: 'createdBy' } })
            .populate({ path: 'testRuns', populate: [
                { path: 'persona', select: 'name' },
                { path: 'artifacts' },
            ] });
        if (!batchTest)
            return res.status(404).json({ error: 'BatchTest not found' });
        // Workspace check first
        if (batchTest.workspace && batchTest.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Check if project creator is in the user's workspace
        const project = batchTest.project;
        if (!project || !project.createdBy) {
            return res.status(500).json({ error: 'BatchTest.project not populated correctly' });
        }
        const creator = project.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Fetch runs in one lightweight query instead of relying on populated docs
        const runDocs = await testrun_model_1.default.find({ _id: { $in: batchTest.testRuns }, trashed: { $ne: true } })
            .select('_id status browserUseStatus scheduledFor persona analysis')
            .populate({ path: 'persona', select: 'name avatarUrl' })
            .lean();
        const result = runDocs.map((tr) => ({
            _id: tr._id,
            personaName: tr.persona && typeof tr.persona === 'object' ? tr.persona.name : undefined,
            personaAvatarUrl: tr.persona && typeof tr.persona === 'object' ? tr.persona.avatarUrl : undefined,
            status: tr.status,
            browserUseStatus: tr.browserUseStatus,
            analysis: tr.analysis,
            scheduledFor: tr.scheduledFor,
            test: String(batchTest.test),
        }));
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test runs for batch test');
    }
};
exports.getTestRunsForBatchTest = getTestRunsForBatchTest;
// Get all trashed batch tests (mirrors getAllBatchTests but filters trashed=true)
const getTrashedBatchTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const workspaceBatchTests = await (0, permissions_1.getWorkspaceBatchTests)(req.workspaceId);
        // Populate testRuns (non-trashed only) so we have status info for counts
        await batchTest_model_1.default.populate(workspaceBatchTests, {
            path: 'testRuns',
            select: 'status',
            match: { trashed: { $ne: true } },
        });
        // Filter for trashed batch tests only
        const batchTests = workspaceBatchTests.filter(bt => bt.trashed === true)
            .sort((a, b) => {
            const aTime = new Date(a.updatedAt || a.createdAt).getTime();
            const bTime = new Date(b.updatedAt || b.createdAt).getTime();
            return bTime - aTime;
        });
        const formatted = batchTests.map(bt => {
            let runArray = Array.isArray(bt.testRuns) ? bt.testRuns.filter(r => r !== null) : [];
            // Ensure unique test run ids to avoid double-counting
            const toKey = (r) => typeof r === 'string' ? r : (r && r._id ? r._id.toString() : String(r));
            runArray = runArray.filter((run, idx, self) => idx === self.findIndex(r => toKey(r) === toKey(run)));
            const successfulRuns = runArray.filter(r => r.status === 'succeeded' || r.status === 'success').length;
            const failedRuns = runArray.filter(r => r.status === 'failed' || r.status === 'error').length;
            return {
                _id: bt._id,
                project: {
                    _id: bt.project?._id,
                    name: bt.project?.name,
                },
                test: {
                    _id: bt.test?._id,
                    name: bt.test?.name,
                    description: bt.test?.description,
                },
                batchPersona: bt.batchPersona && typeof bt.batchPersona === 'object'
                    ? { _id: bt.batchPersona._id, name: bt.batchPersona.name }
                    : bt.batchPersona,
                testrunsCount: runArray.length,
                successfulRuns,
                failedRuns,
                trashed: true,
            };
        });
        res.json(formatted);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get trashed batch tests');
    }
};
exports.getTrashedBatchTests = getTrashedBatchTests;
// Empty trash - permanently delete all trashed batch tests for the user's workspace
const emptyBatchTestTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const workspaceBatchTests = await (0, permissions_1.getWorkspaceBatchTests)(req.workspaceId);
        // Find all trashed batch tests for this workspace
        const trashedBatchTests = workspaceBatchTests.filter(bt => bt.trashed === true);
        const deleteTestRuns = req.query.deleteTestRuns === 'true';
        let deletedCount = 0;
        for (const batchTest of trashedBatchTests) {
            if (deleteTestRuns) {
                // Delete all test runs and artifacts associated with this batch test
                const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
                const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
                const testRuns = await TestRun.find({ _id: { $in: batchTest.testRuns } });
                for (const testRun of testRuns) {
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
                                    try {
                                        const personaDoc = await persona_model_1.default.findById(audio.persona);
                                        if (personaDoc?.elevenLabsVoiceId)
                                            await (0, elevenlabs_service_1.deleteVoice)(personaDoc.elevenLabsVoiceId);
                                    }
                                    catch { }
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
                }
            }
            await batchTest.deleteOne();
            deletedCount++;
        }
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchTest:trashEmptied', { deletedCount, workspace: req.workspaceId });
        }
        res.json({ message: `${deletedCount} batch tests permanently deleted from trash`, deletedCount });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to empty batch test trash');
    }
};
exports.emptyBatchTestTrash = emptyBatchTestTrash;
