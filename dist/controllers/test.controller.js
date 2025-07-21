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
exports.emptyTestTrash = exports.getTrashedTests = exports.getTestRunsForTest = exports.searchTests = exports.getTestsCount = exports.getTestAnalysisHistory = exports.deleteTest = exports.duplicateTest = exports.restoreTestFromTrash = exports.moveTestToTrash = exports.getTest = exports.getTests = exports.updateTest = exports.createTest = void 0;
const test_model_1 = __importDefault(require("../models/test.model"));
const project_model_1 = __importDefault(require("../models/project.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const embedding_service_1 = require("../services/embedding.service");
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
const cloudinary_service_1 = require("../services/cloudinary.service");
const elevenlabs_service_1 = require("../services/elevenlabs.service");
// Create a new test
const createTest = async (req, res) => {
    try {
        const { name, description, project, persona, browserViewportWidth, browserViewportHeight } = req.body;
        if (!name || !description || !project || !persona) {
            return res.status(400).json({ error: "Test name, description, project, and persona are required." });
        }
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        if (!req.workspaceId) {
            return res.status(400).json({ error: "Workspace context missing" });
        }
        // ----- Billing: ensure workspace can create a test -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, { featureId: 'tests' });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Test creation limit reached', code: perm.code, balance: perm.balance });
            }
        }
        catch (permErr) {
            console.error('Billing checkPermission error (create test):', permErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        // ----- Billing: ensure workspace is allowed to specify custom device/viewport -----
        // try {
        //   const permDevice = await checkPermission(req.workspaceId, {
        //     featureId: 'device_types', // boolean feature – no balance deduction
        //   });
        //   if (!permDevice.allowed) {
        //     return res.status(402).json({ error: 'Custom device type not available on current plan', code: permDevice.code });
        //   }
        // } catch (permErr: any) {
        //   console.error('Billing checkPermission error (device types):', permErr);
        //   return res.status(500).json({ error: 'Billing check failed' });
        // }
        // Check that project exists and belongs to the current workspace
        const projectDoc = await project_model_1.default.findById(project);
        if (!projectDoc) {
            return res.status(404).json({ error: "Project not found" });
        }
        if (projectDoc.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: "Project does not belong to current workspace" });
        }
        // Check that persona exists
        const personaDoc = await persona_model_1.default.findById(persona);
        if (!personaDoc) {
            return res.status(404).json({ error: "Persona not found" });
        }
        // Fetch workspace default maxAgentSteps
        let maxAgentSteps = 50;
        try {
            const Workspace = (await Promise.resolve().then(() => __importStar(require('../models/workspace.model')))).default;
            const workspace = await Workspace.findById(req.workspaceId);
            if (workspace && workspace.maxAgentStepsDefault) {
                maxAgentSteps = workspace.maxAgentStepsDefault;
            }
        }
        catch { }
        // Build text used for embedding
        const embeddingTextParts = [name, description];
        if (projectDoc && projectDoc.name)
            embeddingTextParts.push(projectDoc.name);
        const embeddingVector = await (0, embedding_service_1.generateEmbedding)(embeddingTextParts.filter(Boolean).join('\n'));
        const test = await test_model_1.default.create({
            name,
            description,
            project,
            workspace: req.workspaceId,
            personas: [persona],
            createdBy: req.user._id,
            browserViewportWidth,
            browserViewportHeight,
            maxAgentSteps,
            embedding: embeddingVector,
        });
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('test:created', { ...test.toObject(), workspace: req.workspaceId });
        }
        res.status(201).json(test);
        // Billing: deduct 1 test slot
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'tests',
                value: 1,
                idempotencyKey: `test_${test._id}`,
            });
        }
        catch (usageErr) {
            console.error('Autumn trackUsage error (create test):', usageErr);
        }
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create test');
    }
};
exports.createTest = createTest;
// Partially update a test (admin and members: any)
const updateTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only update tests they created themselves
        if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const { name, description, project, persona, browserViewportWidth, browserViewportHeight } = req.body;
        // Allow partial updates: only update fields that are present
        if (name !== undefined)
            test.name = name;
        if (description !== undefined)
            test.description = description;
        if (project !== undefined) {
            // Validate that the new project belongs to the same workspace
            const projectDoc = await project_model_1.default.findById(project);
            if (!projectDoc) {
                return res.status(404).json({ error: "Project not found" });
            }
            if (projectDoc.workspace?.toString() !== req.workspaceId) {
                return res.status(403).json({ error: "Project does not belong to current workspace" });
            }
            test.project = project;
        }
        if (persona !== undefined) {
            // If personas array does not exist, initialize it
            if (!Array.isArray(test.personas))
                test.personas = [];
            // Remove if already present (to avoid duplicates)
            test.personas = test.personas.filter((p) => String(p) !== String(persona));
            // Unshift new persona to the front
            test.personas.unshift(persona);
        }
        if (browserViewportWidth !== undefined)
            test.browserViewportWidth = browserViewportWidth;
        if (browserViewportHeight !== undefined)
            test.browserViewportHeight = browserViewportHeight;
        // If name, description or project changed, regenerate embedding
        const needsEmbeddingUpdate = name !== undefined || description !== undefined || project !== undefined;
        if (needsEmbeddingUpdate) {
            const projectName = (await project_model_1.default.findById(test.project))?.name || '';
            const embeddingVector = await (0, embedding_service_1.generateEmbedding)([
                test.name,
                test.description,
                projectName,
            ].filter(Boolean).join('\n'));
            test.embedding = embeddingVector;
        }
        await test.save();
        // Populate project and personas so the response contains names for immediate UI use
        await test.populate('project', 'name');
        await test.populate('personas', 'name');
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('test:updated', { ...test.toObject(), workspace: req.workspaceId });
        }
        res.json(test);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update test');
    }
};
exports.updateTest = updateTest;
// Get all tests (admin and members: all)
const getTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see all tests created in the workspace
        const tests = await test_model_1.default.find({
            workspace: req.workspaceId,
            trashed: { $ne: true }
        }).populate('createdBy');
        // Populate necessary fields
        await test_model_1.default.populate(tests, [
            { path: 'project', select: 'name' },
            { path: 'personas', select: 'name' },
            { path: 'runs', select: 'status' }
        ]);
        // Build detailed response objects for each accessible test
        const detailedTests = await Promise.all(tests.map(async (testDoc) => {
            // Compute run counts
            const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: 'succeeded' }),
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: 'failed' }),
                testrun_model_1.default.countDocuments({ test: testDoc._id }),
            ]);
            const creator = testDoc.createdBy;
            const creatorSafe = creator ? {
                name: `${creator.firstName} ${creator.lastName}`.trim(),
                role: creator.role,
            } : null;
            return {
                _id: testDoc._id,
                name: testDoc.name,
                description: testDoc.description,
                project: testDoc.project ? { _id: testDoc.project._id, name: testDoc.project.name } : null,
                persona: (() => {
                    if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
                        const p = testDoc.personas[0];
                        return p ? { _id: p._id, name: p.name } : null;
                    }
                    if (testDoc.persona) {
                        return { _id: testDoc.persona._id, name: testDoc.persona.name };
                    }
                    return null;
                })(),
                personas: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas.map(p => p && ({ _id: p._id, name: p.name })).filter(Boolean);
                    }
                    return [];
                })(),
                personaNames: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas.map(p => p && p.name).filter(Boolean);
                    }
                    return [];
                })(),
                successfulRuns,
                failedRuns,
                totalRuns,
                analysis: testDoc.analysis,
                // Include viewport fields so clients can derive device type
                browserViewportWidth: testDoc.browserViewportWidth,
                browserViewportHeight: testDoc.browserViewportHeight,
                createdBy: creatorSafe,
                createdAt: testDoc.createdAt,
                updatedAt: testDoc.updatedAt,
            };
        }));
        // Pagination
        const pageNum = parseInt(String(req.query.page || '1'), 10);
        const lim = parseInt(String(req.query.limit || '25'), 10);
        const total = detailedTests.length;
        const start = (pageNum - 1) * lim;
        const paged = detailedTests.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(start, start + lim);
        res.json({ total, page: pageNum, limit: lim, data: paged });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get tests');
    }
};
exports.getTests = getTests;
// Get a single test by ID (admin and members: any)
const getTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id)
            .populate('createdBy')
            .populate('project', 'name')
            .populate('personas', 'name');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view any test in the workspace
        // Compute run counts
        const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
            testrun_model_1.default.countDocuments({ test: req.params.id, status: 'succeeded' }),
            testrun_model_1.default.countDocuments({ test: req.params.id, status: 'failed' }),
            testrun_model_1.default.countDocuments({ test: req.params.id }),
        ]);
        const creator = test.createdBy;
        const creatorSafe = creator ? {
            name: `${creator.firstName} ${creator.lastName}`.trim(),
            role: creator.role,
        } : null;
        const personasArr = Array.isArray(test.personas)
            ? test.personas.map(p => p && ({ _id: p._id, name: p.name })).filter(Boolean)
            : [];
        const personaNames = personasArr.map(p => p.name);
        const response = {
            _id: test._id,
            name: test.name,
            description: test.description,
            project: test.project ? { _id: test.project._id, name: test.project.name } : null,
            personaNames,
            personas: personasArr,
            successfulRuns,
            failedRuns,
            totalRuns,
            analysis: test.analysis?.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
            browserViewportWidth: test.browserViewportWidth,
            browserViewportHeight: test.browserViewportHeight,
            createdBy: creatorSafe,
            createdAt: test.createdAt,
            updatedAt: test.updatedAt,
        };
        res.json(response);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test');
    }
};
exports.getTest = getTest;
// Move a test to trash (soft delete)
const moveTestToTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only trash tests they created themselves
        if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        test.trashed = true;
        await test.save();
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('test:trashed', { _id: test._id, test: test.toObject(), workspace: req.workspaceId });
        }
        res.json({ message: "Test moved to trash", test });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to move test to trash');
    }
};
exports.moveTestToTrash = moveTestToTrash;
// Restore a test from trash
const restoreTestFromTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only restore tests they created themselves
        if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        test.trashed = false;
        await test.save();
        // Emit realtime event with workspace context
        const io = req.app.get('io');
        if (io)
            io.emit('test:restored', { _id: test._id, test: test.toObject(), workspace: req.workspaceId });
        res.json({ message: "Test restored", test });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to restore test from trash');
    }
};
exports.restoreTestFromTrash = restoreTestFromTrash;
// Duplicate a test (clone name, description, project, persona)
const duplicateTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Find original test
        const original = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!original)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (original.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Determine new unique name from workspace tests
        const workspaceTests = await test_model_1.default.find({ workspace: req.workspaceId });
        const baseName = original.name.replace(/ \(\d+\)$/g, "");
        const regex = new RegExp(`^${baseName} \\((\\d+)\\)$`);
        let max = 0;
        workspaceTests.forEach(t => {
            const m = t.name.match(regex);
            if (m) {
                const num = parseInt(m[1], 10);
                if (num > max)
                    max = num;
            }
        });
        const newName = `${baseName} (${max + 1})`;
        // ----- Billing: ensure workspace can create an additional test -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, { featureId: 'tests' });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Test creation limit reached', code: perm.code, balance: perm.balance });
            }
        }
        catch (permErr) {
            console.error('Billing checkPermission error (duplicate test):', permErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        const duplicated = await test_model_1.default.create({
            name: newName,
            description: original.description,
            project: original.project,
            workspace: req.workspaceId,
            personas: original.personas,
            createdBy: req.user._id,
        });
        // Emit realtime event with workspace context
        const io = req.app.get('io');
        if (io)
            io.emit('test:created', { ...duplicated.toObject(), workspace: req.workspaceId });
        res.status(201).json(duplicated);
        // Billing: deduct 1 test slot
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'tests',
                value: 1,
                idempotencyKey: `test_${duplicated._id}`,
            });
        }
        catch (usageErr) {
            console.error('Autumn trackUsage error (duplicate test):', usageErr);
        }
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to duplicate test');
    }
};
exports.duplicateTest = duplicateTest;
// Update deleteTest to support an optional ?deleteTestRuns=true query parameter. If true, delete all test runs and their artifacts as before. If false or absent, only delete the test document itself.
const deleteTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only delete tests they created themselves
        if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const io = req.app.get('io');
        const deleteTestRuns = req.query.deleteTestRuns === 'true';
        if (deleteTestRuns) {
            // Delete all test runs and artifacts associated with this test
            const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
            const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
            const testRuns = await TestRun.find({ test: test._id });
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
                            }
                            try {
                                const personaDoc = await persona_model_1.default.findById(audio.persona);
                                if (personaDoc?.elevenLabsVoiceId) {
                                    await (0, elevenlabs_service_1.deleteVoice)(personaDoc.elevenLabsVoiceId);
                                }
                            }
                            catch (e) {
                                console.warn('Failed to delete ElevenLabs voice for persona', audio.persona?.toString());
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
                if (io) {
                    io.emit('testRun:deleted', { _id: testRun._id, workspace: req.workspaceId });
                }
            }
        }
        await test.deleteOne();
        // Emit Socket.IO event for real-time updates with workspace context
        if (io) {
            io.emit('test:deleted', { _id: req.params.id, workspace: req.workspaceId });
        }
        // Billing: refund 1 test slot
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'tests',
                value: -1,
                idempotencyKey: `deltest_${test._id}`,
            });
        }
        catch (refundErr) {
            console.error('Autumn trackUsage error (delete test):', refundErr);
        }
        res.json({ message: "Test deleted" });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete test');
    }
};
exports.deleteTest = deleteTest;
const getTestAnalysisHistory = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const test = await test_model_1.default.findById(req.params.id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view analysis history for any test in the workspace
        const analysisHistory = Array.isArray(test.analysis) ? test.analysis : [];
        res.json(analysisHistory);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test analysis history');
    }
};
exports.getTestAnalysisHistory = getTestAnalysisHistory;
// Get total tests count (analytics)
const getTestsCount = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see count of all tests in the workspace
        const count = await test_model_1.default.countDocuments({
            workspace: req.workspaceId,
            trashed: { $ne: true }
        });
        res.json({ count });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get tests count');
    }
};
exports.getTestsCount = getTestsCount;
// --- Advanced search, filter, sort & paginate tests ---
const searchTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // 1. Get all tests for this workspace
        const workspaceTests = await test_model_1.default.find({
            workspace: req.workspaceId
        }).populate([
            { path: 'createdBy' },
            { path: 'project', select: 'name' },
            { path: 'personas', select: 'name' },
            { path: 'runs', select: 'status' }
        ]);
        // 2. Apply query-param filters
        const { q, project, persona, role, runStatus, createdFrom, createdTo, sort = 'updated', order = 'desc', page = '1', limit = '25', } = req.query;
        let filtered = workspaceTests.filter(t => t.trashed !== true);
        if (q) {
            const regex = new RegExp(q, 'i');
            filtered = filtered.filter(t => {
                if (regex.test(t.name) || regex.test(t.description || ''))
                    return true;
                // project name
                if (t.project && regex.test((t.project?.name || '')))
                    return true;
                // persona name
                if (t.personas && regex.test((t.personas?.map(p => p.name) || []).join(' ')))
                    return true;
                // creator name
                const creator = t.createdBy;
                if (creator) {
                    const creatorName = `${creator.firstName ?? ''} ${creator.lastName ?? ''}`.trim();
                    if (regex.test(creatorName))
                        return true;
                }
                return false;
            });
        }
        if (project) {
            const arr = project.split(',');
            filtered = filtered.filter(t => {
                if (!t.project)
                    return false;
                // t.project can be populated object or ID string
                const projId = typeof t.project === 'string' ? t.project : t.project._id;
                return arr.includes(String(projId));
            });
        }
        if (persona) {
            const arr = persona.split(',');
            filtered = filtered.filter(t => {
                if (!t.personas)
                    return false;
                const persIds = typeof t.personas === 'string' ? [t.personas] : t.personas.map(p => typeof p === 'string' ? p : p._id);
                return persIds.some(persId => arr.includes(String(persId)));
            });
        }
        if (role) {
            filtered = filtered.filter(t => t.createdBy.role === role);
        }
        if (runStatus) {
            const withStatus = [];
            for (const t of filtered) {
                const succ = await testrun_model_1.default.countDocuments({ test: t._id, status: 'succeeded' });
                const fail = await testrun_model_1.default.countDocuments({ test: t._id, status: 'failed' });
                if (runStatus === 'never' && succ === 0 && fail === 0) {
                    withStatus.push(t);
                }
                else if (runStatus === 'success' && succ > 0) {
                    withStatus.push(t);
                }
                else if (runStatus === 'failed' && fail > 0) {
                    withStatus.push(t);
                }
            }
            filtered = withStatus;
        }
        if (createdFrom || createdTo) {
            const from = createdFrom ? new Date(createdFrom) : new Date(0);
            const to = createdTo ? new Date(createdTo) : new Date();
            filtered = filtered.filter(t => t.createdAt >= from && t.createdAt <= to);
        }
        // 3. Sorting
        const dir = order === 'asc' ? 1 : -1;
        filtered.sort((a, b) => {
            let av;
            let bv;
            switch (sort) {
                case 'name':
                    av = a.name.toLowerCase();
                    bv = b.name.toLowerCase();
                    break;
                case 'project':
                    av = (a.project?.name || '').toLowerCase();
                    bv = (b.project?.name || '').toLowerCase();
                    break;
                case 'succRuns':
                    av = a.runs?.filter((r) => r.status === 'succeeded').length || 0;
                    bv = b.runs?.filter((r) => r.status === 'succeeded').length || 0;
                    break;
                case 'failRuns':
                    av = a.runs?.filter((r) => r.status === 'failed').length || 0;
                    bv = b.runs?.filter((r) => r.status === 'failed').length || 0;
                    break;
                case 'created':
                    av = a.createdAt;
                    bv = b.createdAt;
                    break;
                default: // updated
                    av = a.updatedAt;
                    bv = b.updatedAt;
            }
            if (av < bv)
                return -1 * dir;
            if (av > bv)
                return 1 * dir;
            return 0;
        });
        // 4. Pagination
        const pageNum = Math.max(1, parseInt(page, 10));
        const lim = Math.max(1, Math.min(100, parseInt(limit, 10)));
        const total = filtered.length;
        const paged = filtered.slice((pageNum - 1) * lim, pageNum * lim);
        // 5. Map to response schema with accurate run counts
        const resp = await Promise.all(paged.map(async (t) => {
            const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
                testrun_model_1.default.countDocuments({ test: t._id, status: 'succeeded' }),
                testrun_model_1.default.countDocuments({ test: t._id, status: 'failed' }),
                testrun_model_1.default.countDocuments({ test: t._id }),
            ]);
            return {
                _id: t._id,
                name: t.name,
                description: t.description,
                project: t.project ? { _id: t.project._id, name: t.project.name } : null,
                persona: (() => {
                    if (Array.isArray(t.personas) && t.personas.length > 0) {
                        const p = t.personas[0];
                        return p ? { _id: p._id, name: p.name } : null;
                    }
                    if (t.persona) {
                        return { _id: t.persona._id, name: t.persona.name };
                    }
                    return null;
                })(),
                personas: (() => {
                    if (Array.isArray(t.personas)) {
                        return t.personas.map(p => p && ({ _id: p._id, name: p.name })).filter(Boolean);
                    }
                    return [];
                })(),
                personaNames: (() => {
                    if (Array.isArray(t.personas)) {
                        return t.personas.map(p => p && p.name).filter(Boolean);
                    }
                    return [];
                })(),
                createdBy: {
                    name: `${t.createdBy.firstName} ${t.createdBy.lastName}`.trim(),
                    role: t.createdBy.role,
                },
                runsCount: successfulRuns + failedRuns,
                successfulRuns,
                failedRuns,
                totalRuns,
                updatedAt: t.updatedAt,
                createdAt: t.createdAt,
            };
        }));
        res.json({ total, page: pageNum, limit: lim, data: resp });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to search tests');
    }
};
exports.searchTests = searchTests;
// Get all testruns for a test (non-trashed only)
const getTestRunsForTest = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        // Check test exists and access
        const test = await test_model_1.default.findById(id).populate('createdBy');
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        // Check if test belongs to the current workspace
        if (test.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view test runs for any test in the workspace
        // Find all non-trashed testruns for this test
        const testruns = await testrun_model_1.default.find({ test: id, trashed: { $ne: true } })
            .populate({ path: 'persona', select: 'name avatarUrl' })
            .populate('artifacts');
        const result = testruns.map(tr => {
            const personaName = tr.persona && typeof tr.persona === 'object' && 'name' in tr.persona ? tr.persona.name : undefined;
            const personaAvatarUrl = tr.persona && typeof tr.persona === 'object' && 'avatarUrl' in tr.persona ? tr.persona.avatarUrl : undefined;
            const recordings = (tr.artifacts || []).filter((a) => a.type === 'recording');
            return {
                _id: tr._id,
                personaName,
                personaAvatarUrl,
                status: tr.status,
                browserUseStatus: tr.browserUseStatus,
                stepsWithScreenshots: tr.stepsWithScreenshots,
                recordings,
                analysis: tr.analysis,
                test: id,
                scheduledFor: tr.scheduledFor,
            };
        });
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get test runs for test');
    }
};
exports.getTestRunsForTest = getTestRunsForTest;
// Get all trashed tests
const getTrashedTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see all trashed tests created in the workspace
        const trashedTests = await test_model_1.default.find({
            workspace: req.workspaceId,
            trashed: true
        });
        // Populate necessary fields
        await test_model_1.default.populate(trashedTests, [
            { path: 'createdBy' },
            { path: 'project', select: 'name' },
            { path: 'personas', select: 'name' }
        ]);
        // Build response with run counts
        const detailedTests = await Promise.all(trashedTests.map(async (testDoc) => {
            const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: 'succeeded' }),
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: 'failed' }),
                testrun_model_1.default.countDocuments({ test: testDoc._id }),
            ]);
            return {
                _id: testDoc._id,
                name: testDoc.name,
                description: testDoc.description,
                project: testDoc.project ? { _id: testDoc.project._id, name: testDoc.project.name } : null,
                persona: (() => {
                    if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
                        const p = testDoc.personas[0];
                        return p ? { _id: p._id, name: p.name } : null;
                    }
                    if (testDoc.persona) {
                        return { _id: testDoc.persona._id, name: testDoc.persona.name };
                    }
                    return null;
                })(),
                personas: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas.map(p => p && ({ _id: p._id, name: p.name })).filter(Boolean);
                    }
                    return [];
                })(),
                personaNames: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas.map(p => p && p.name).filter(Boolean);
                    }
                    return [];
                })(),
                successfulRuns,
                failedRuns,
                totalRuns,
                trashed: true,
            };
        }));
        res.json(detailedTests);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get trashed tests');
    }
};
exports.getTrashedTests = getTrashedTests;
// Empty trash - permanently delete all trashed tests for the user's workspace
const emptyTestTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        let trashedTests;
        if (userRole === 'admin') {
            // Admins can delete all trashed tests in their workspace
            trashedTests = await test_model_1.default.find({
                workspace: req.workspaceId,
                trashed: true
            });
        }
        else {
            // Members can only delete trashed tests they created themselves in this workspace
            trashedTests = await test_model_1.default.find({
                createdBy: req.user._id,
                workspace: req.workspaceId,
                trashed: true
            });
        }
        const deleteTestRuns = req.query.deleteTestRuns === 'true';
        let deletedCount = 0;
        const io = req.app.get('io');
        for (const test of trashedTests) {
            if (deleteTestRuns) {
                // Delete all test runs and artifacts associated with this test
                const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
                const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
                const testRuns = await TestRun.find({ test: test._id });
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
                                }
                                try {
                                    const personaDoc = await persona_model_1.default.findById(audio.persona);
                                    if (personaDoc?.elevenLabsVoiceId) {
                                        await (0, elevenlabs_service_1.deleteVoice)(personaDoc.elevenLabsVoiceId);
                                    }
                                }
                                catch (e) {
                                    console.warn('Failed to delete ElevenLabs voice for persona', audio.persona?.toString());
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
            await test.deleteOne();
            deletedCount++;
            if (io) {
                io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
            }
        }
        // Emit Socket.IO event for real-time updates with workspace context
        if (io) {
            io.emit('test:trashEmptied', { deletedCount, workspace: req.workspaceId });
        }
        // Billing: refund deletedCount test slots back to balance (single aggregated entry)
        if (deletedCount > 0) {
            try {
                await (0, autumn_service_1.trackUsage)({
                    workspaceId: req.workspaceId,
                    featureId: 'tests',
                    value: -deletedCount,
                    idempotencyKey: `emptytesttrash_${req.workspaceId}_${Date.now()}`,
                });
            }
            catch (refundErr) {
                console.error('Autumn trackUsage error (empty test trash):', refundErr);
            }
        }
        res.json({ message: `${deletedCount} tests permanently deleted from trash`, deletedCount });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to empty test trash');
    }
};
exports.emptyTestTrash = emptyTestTrash;
