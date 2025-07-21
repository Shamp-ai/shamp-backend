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
exports.getProjectTestruns = exports.getProjectTests = exports.emptyProjectTrash = exports.getTrashedProjects = exports.getProjectsCount = exports.restoreProjectFromTrash = exports.moveProjectToTrash = exports.deleteProject = exports.updateProject = exports.getProject = exports.getProjects = exports.createProject = void 0;
const project_model_1 = __importDefault(require("../models/project.model"));
const crypto_1 = require("../utils/crypto");
const test_model_1 = __importDefault(require("../models/test.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const screenshotone_service_1 = require("../services/screenshotone.service");
const cloudinary_service_1 = require("../services/cloudinary.service");
const elevenlabs_service_1 = require("../services/elevenlabs.service");
const persona_model_1 = __importDefault(require("../models/persona.model"));
const validation_1 = require("../utils/validation");
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
function isEncrypted(val) {
    return typeof val === 'string' && val.split(':').length === 3;
}
// Create a new project
const createProject = async (req, res) => {
    try {
        let { name, description, url, authCredentials, paymentCredentials } = req.body;
        if (!name || !url) {
            return res.status(400).json({ error: "Project name and url are required." });
        }
        name = (0, validation_1.capitalizeName)(name);
        if (!(0, validation_1.validateUrl)(url)) {
            return res.status(400).json({ error: "Invalid project URL. Please provide a valid http(s):// URL." });
        }
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        if (!req.workspaceId) {
            return res.status(400).json({ error: "Workspace context missing" });
        }
        // ----- Billing: ensure workspace can create a project -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'projects', // verify quota only
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Project creation limit reached', code: perm.code, balance: perm.balance });
            }
        }
        catch (permErr) {
            console.error('Autumn checkPermission error (project create):', permErr);
            // Fail-safe: block creation if billing check fails unexpectedly
            return res.status(500).json({ error: 'Billing check failed' });
        }
        // Encrypt credentials if present
        let encryptedAuth = undefined;
        if (authCredentials && typeof authCredentials === 'object') {
            encryptedAuth = {};
            for (const [k, v] of Object.entries(authCredentials)) {
                if (typeof v === 'string')
                    encryptedAuth[k] = isEncrypted(v) ? v : (0, crypto_1.encrypt)(v);
            }
        }
        let encryptedPayment = undefined;
        if (paymentCredentials && typeof paymentCredentials === 'object') {
            encryptedPayment = {};
            for (const [k, v] of Object.entries(paymentCredentials)) {
                if (typeof v === 'string')
                    encryptedPayment[k] = isEncrypted(v) ? v : (0, crypto_1.encrypt)(v);
            }
        }
        // Generate screenshot and upload to Cloudinary
        let previewImageUrl = undefined;
        try {
            const screenshotBuffer = await screenshotone_service_1.ScreenshotOneService.getScreenshot(url);
            previewImageUrl = await cloudinary_service_1.CloudinaryService.uploadScreenshotBuffer(screenshotBuffer, name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
        }
        catch (err) {
            previewImageUrl = undefined;
        }
        const project = await project_model_1.default.create({
            name,
            description,
            url,
            authCredentials: encryptedAuth,
            paymentCredentials: encryptedPayment,
            createdBy: req.user._id,
            workspace: req.workspaceId,
            previewImageUrl,
        });
        // Populate createdBy for Socket.IO event
        await project.populate('createdBy');
        // Never return decrypted credentials
        const projectObj = project.toObject();
        projectObj.authCredentials = undefined;
        projectObj.paymentCredentials = undefined;
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('project:created', { ...projectObj, workspace: req.workspaceId });
        }
        // Deduct one project from balance (idempotent key = project id)
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'projects',
                value: 1,
                idempotencyKey: `proj_${project._id}`,
            });
        }
        catch (usageErr) {
            console.error('Autumn trackUsage error (project create):', usageErr);
        }
        res.status(201).json(projectObj);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create project');
    }
};
exports.createProject = createProject;
// Get all projects (admin and members: all)
const getProjects = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see all projects created in the workspace
        const projects = await project_model_1.default.find({
            workspace: req.workspaceId
        }).populate('createdBy');
        const accessibleProjects = [];
        for (const project of projects) {
            if (project.trashed !== true) {
                // Count tests and test runs for this project
                const tests = await test_model_1.default.find({ project: project._id }).select('_id');
                const testsCount = tests.length;
                const testIds = tests.map(t => t._id);
                const testRunsCount = testIds.length
                    ? await testrun_model_1.default.countDocuments({ test: { $in: testIds }, trashed: { $ne: true } })
                    : 0;
                // Find the most recent test run for this project
                const lastTestRun = testIds.length
                    ? await testrun_model_1.default.findOne({ test: { $in: testIds }, trashed: { $ne: true } })
                        .sort({ finishedAt: -1, createdAt: -1 })
                        .select('finishedAt createdAt')
                    : null;
                let lastTestRunAt = null;
                if (lastTestRun) {
                    lastTestRunAt = lastTestRun.finishedAt || lastTestRun.createdAt;
                }
                const projectObj = project.toObject();
                projectObj.testsCount = testsCount;
                projectObj.testRunsCount = testRunsCount;
                projectObj.lastTestRunAt = lastTestRunAt;
                // Decrypt credentials before pushing
                if (projectObj.authCredentials) {
                    projectObj.authCredentials = Object.fromEntries(Object.entries(projectObj.authCredentials).map(([k, v]) => {
                        try {
                            const decrypted = (0, crypto_1.decrypt)(v);
                            return [k, decrypted];
                        }
                        catch (err) {
                            return [k, ''];
                        }
                    }));
                }
                if (projectObj.paymentCredentials) {
                    projectObj.paymentCredentials = Object.fromEntries(Object.entries(projectObj.paymentCredentials).map(([k, v]) => {
                        try {
                            const decrypted = (0, crypto_1.decrypt)(v);
                            return [k, decrypted];
                        }
                        catch (err) {
                            return [k, ''];
                        }
                    }));
                }
                accessibleProjects.push(projectObj);
            }
        }
        // Sort projects by most recent activity (creation, update, or test run)
        accessibleProjects.sort((a, b) => {
            // Get the most recent timestamp for each project
            const getRecentTimestamp = (project) => {
                const timestamps = [];
                // Add creation timestamp
                if (project.createdAt) {
                    timestamps.push(new Date(project.createdAt).getTime());
                }
                // Add update timestamp (for restored projects)
                if (project.updatedAt) {
                    timestamps.push(new Date(project.updatedAt).getTime());
                }
                // Add last test run timestamp
                if (project.lastTestRunAt) {
                    timestamps.push(new Date(project.lastTestRunAt).getTime());
                }
                // Return the most recent timestamp
                return Math.max(...timestamps);
            };
            const aTimestamp = getRecentTimestamp(a);
            const bTimestamp = getRecentTimestamp(b);
            // Sort by most recent timestamp (descending)
            return bTimestamp - aTimestamp;
        });
        res.json(accessibleProjects);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch projects');
    }
};
exports.getProjects = getProjects;
// Get a single project by ID (admin and members: any)
const getProject = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.id).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view any project in the workspace
        // Decrypt credentials before returning
        const projectObj = project.toObject();
        if (projectObj.authCredentials) {
            projectObj.authCredentials = Object.fromEntries(Object.entries(projectObj.authCredentials).map(([k, v]) => {
                try {
                    const decrypted = (0, crypto_1.decrypt)(v);
                    return [k, decrypted];
                }
                catch (err) {
                    return [k, ''];
                }
            }));
        }
        if (projectObj.paymentCredentials) {
            projectObj.paymentCredentials = Object.fromEntries(Object.entries(projectObj.paymentCredentials).map(([k, v]) => {
                try {
                    const decrypted = (0, crypto_1.decrypt)(v);
                    return [k, decrypted];
                }
                catch (err) {
                    return [k, ''];
                }
            }));
        }
        res.json(projectObj);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get project');
    }
};
exports.getProject = getProject;
// Update a project (admin and members: any)
const updateProject = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.id).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only update projects they created themselves
        if (userRole === 'member' && project.createdBy.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        let { name, description, url, authCredentials, paymentCredentials } = req.body;
        let urlChanged = false;
        if (name !== undefined)
            project.name = (0, validation_1.capitalizeName)(name);
        if (description !== undefined)
            project.description = description;
        if (url !== undefined && url !== project.url) {
            if (!(0, validation_1.validateUrl)(url)) {
                return res.status(400).json({ error: "Invalid project URL. Please provide a valid http(s):// URL." });
            }
            project.url = url;
            urlChanged = true;
        }
        if (authCredentials !== undefined) {
            // Replace credentials with new/updated ones (removes deleted/renamed keys)
            const encryptedAuth = {};
            for (const [k, v] of Object.entries(authCredentials)) {
                if (typeof v === 'string')
                    encryptedAuth[k] = isEncrypted(v) ? v : (0, crypto_1.encrypt)(v);
            }
            project.authCredentials = encryptedAuth;
        }
        if (paymentCredentials !== undefined) {
            const encryptedPayment = {};
            for (const [k, v] of Object.entries(paymentCredentials)) {
                if (typeof v === 'string')
                    encryptedPayment[k] = isEncrypted(v) ? v : (0, crypto_1.encrypt)(v);
            }
            project.paymentCredentials = encryptedPayment;
        }
        // If URL changed, regenerate screenshot
        if (urlChanged) {
            // Preserve old preview URL to delete after successful replacement
            const oldPreviewUrl = project.previewImageUrl;
            try {
                const screenshotBuffer = await screenshotone_service_1.ScreenshotOneService.getScreenshot(project.url);
                const newPreviewUrl = await cloudinary_service_1.CloudinaryService.uploadScreenshotBuffer(screenshotBuffer, project.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
                project.previewImageUrl = newPreviewUrl;
                // Delete previous preview image if it existed
                if (oldPreviewUrl) {
                    try {
                        const matches = oldPreviewUrl.match(/\/project_previews\/([^\.\/]+)\./);
                        if (matches && matches[1]) {
                            const publicId = `project_previews/${matches[1]}`;
                            await cloudinary_service_1.CloudinaryService.deleteAvatar(publicId);
                        }
                    }
                    catch (delErr) {
                        console.error('Failed to delete old project preview image from Cloudinary:', delErr);
                    }
                }
            }
            catch (err) {
                // Keep existing preview image if new generation failed
                console.error('Failed to regenerate project preview image:', err);
            }
        }
        await project.save();
        // Never return decrypted credentials
        const projectObj = project.toObject();
        projectObj.authCredentials = undefined;
        projectObj.paymentCredentials = undefined;
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('project:updated', { ...projectObj, workspace: req.workspaceId });
        }
        res.json(projectObj);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update project');
    }
};
exports.updateProject = updateProject;
// Delete a project (admin and members: any)
const deleteProject = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.id).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only delete projects they created themselves
        if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const io = req.app.get('io');
        const deleteTests = req.query.deleteTests === 'true';
        if (deleteTests) {
            // Delete all tests, test runs, and artifacts associated with the project
            const Test = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
            const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
            const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
            const tests = await Test.find({ project: project._id });
            for (const test of tests) {
                // Delete all test runs for this test
                const testRuns = await TestRun.find({ test: test._id });
                for (const testRun of testRuns) {
                    // Delete all artifacts for this test run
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
                    if (io) {
                        io.emit('testRun:deleted', { _id: testRun._id, workspace: req.workspaceId });
                    }
                }
                await test.deleteOne();
                if (io) {
                    io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
                }
            }
        }
        // Delete preview image from Cloudinary if exists
        if (project.previewImageUrl) {
            try {
                // Extract publicId from Cloudinary URL (project_previews/filename)
                const matches = project.previewImageUrl.match(/\/project_previews\/([^\.\/]+)\./);
                if (matches && matches[1]) {
                    const publicId = `project_previews/${matches[1]}`;
                    await cloudinary_service_1.CloudinaryService.deleteAvatar(publicId);
                }
            }
            catch (err) {
                // Log error but continue deletion
                console.error('Failed to delete project preview image from Cloudinary:', err);
            }
        }
        await project.deleteOne();
        // Emit Socket.IO event for real-time updates with workspace context
        if (io) {
            io.emit('project:deleted', { _id: req.params.id, workspace: req.workspaceId });
        }
        // Billing: refund one project slot back to the workspace balance
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'projects',
                value: -1,
                idempotencyKey: `delproj_${project._id}`,
            });
        }
        catch (refundErr) {
            console.error('Autumn trackUsage error (project delete):', refundErr);
        }
        res.json({ message: "Project deleted" });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete project');
    }
};
exports.deleteProject = deleteProject;
// Move a project to trash (soft delete)
const moveProjectToTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.id).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only trash projects they created themselves
        if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        project.trashed = true;
        await project.save();
        // Emit Socket.IO event for real-time updates with workspace context
        const io = req.app.get('io');
        if (io) {
            io.emit('project:trashed', { ...project.toObject(), workspace: req.workspaceId });
        }
        res.json({ message: "Project moved to trash", project });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to move project to trash');
    }
};
exports.moveProjectToTrash = moveProjectToTrash;
// Restore a project from trash
const restoreProjectFromTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.id).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Members can only restore projects they created themselves
        if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        project.trashed = false;
        await project.save();
        // Emit event with workspace context
        const io = req.app.get('io');
        if (io)
            io.emit('project:updated', { ...project.toObject(), workspace: req.workspaceId });
        res.json({ message: 'Project restored', project });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to restore project from trash');
    }
};
exports.restoreProjectFromTrash = restoreProjectFromTrash;
// Get total projects count (analytics)
const getProjectsCount = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see count of all projects in the workspace
        const count = await project_model_1.default.countDocuments({
            workspace: req.workspaceId,
            trashed: { $ne: true }
        });
        res.json({ count });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get projects count');
    }
};
exports.getProjectsCount = getProjectsCount;
// Get trashed projects (admin and members: all)
const getTrashedProjects = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can see all trashed projects created in the workspace
        const trashedProjects = await project_model_1.default.find({
            workspace: req.workspaceId,
            trashed: true
        }).populate('createdBy');
        res.json(trashedProjects);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get trashed projects');
    }
};
exports.getTrashedProjects = getTrashedProjects;
// Empty trash - permanently delete all trashed projects for the user's workspace
const emptyProjectTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        let trashedProjects;
        if (userRole === 'admin') {
            // Admins can delete all trashed projects in their workspace
            trashedProjects = await project_model_1.default.find({
                workspace: req.workspaceId,
                trashed: true
            });
        }
        else {
            // Members can only delete trashed projects they created themselves in this workspace
            trashedProjects = await project_model_1.default.find({
                createdBy: req.user._id,
                workspace: req.workspaceId,
                trashed: true
            });
        }
        const deleteTests = req.query.deleteTests === 'true';
        let deletedCount = 0;
        const io = req.app.get('io');
        for (const project of trashedProjects) {
            if (deleteTests) {
                // Delete all tests, test runs, and artifacts associated with the project
                const Test = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
                const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
                const Artifact = (await Promise.resolve().then(() => __importStar(require('../models/artifact.model')))).default;
                const tests = await Test.find({ project: project._id });
                for (const test of tests) {
                    // Delete all test runs for this test
                    const testRuns = await TestRun.find({ test: test._id });
                    for (const testRun of testRuns) {
                        // Delete all artifacts for this test run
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
                        if (io) {
                            io.emit('testRun:deleted', { _id: testRun._id, workspace: req.workspaceId });
                        }
                    }
                    await test.deleteOne();
                    if (io) {
                        io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
                    }
                }
            }
            // Delete preview image from Cloudinary if exists
            if (project.previewImageUrl) {
                try {
                    // Extract publicId from Cloudinary URL (project_previews/filename)
                    const matches = project.previewImageUrl.match(/\/project_previews\/([^\.\/]+)\./);
                    if (matches && matches[1]) {
                        const publicId = `project_previews/${matches[1]}`;
                        await cloudinary_service_1.CloudinaryService.deleteAvatar(publicId);
                    }
                }
                catch (err) {
                    // Log error but continue deletion
                    console.error('Failed to delete project preview image from Cloudinary:', err);
                }
            }
            await project.deleteOne();
            deletedCount++;
            if (io) {
                io.emit('project:deleted', { _id: project._id, workspace: req.workspaceId });
            }
        }
        // Emit Socket.IO event for real-time updates with workspace context
        if (io) {
            io.emit('project:trashEmptied', { deletedCount, workspace: req.workspaceId });
        }
        // Billing: refund deletedCount project slots
        if (deletedCount > 0) {
            try {
                await (0, autumn_service_1.trackUsage)({
                    workspaceId: req.workspaceId,
                    featureId: 'projects',
                    value: -deletedCount,
                    idempotencyKey: `emptyprojtrash_${req.workspaceId}_${Date.now()}`,
                });
            }
            catch (refundErr) {
                console.error('Autumn trackUsage error (empty project trash):', refundErr);
            }
        }
        res.json({ message: `${deletedCount} projects permanently deleted from trash`, deletedCount });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to empty project trash');
    }
};
exports.emptyProjectTrash = emptyProjectTrash;
// Get all tests for a project
const getProjectTests = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.projectId).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view tests for any project in the workspace
        const tests = await test_model_1.default.find({ project: req.params.projectId, trashed: { $ne: true } });
        res.json(tests);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get project tests');
    }
};
exports.getProjectTests = getProjectTests;
// Get all testruns for a project
const getProjectTestruns = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const project = await project_model_1.default.findById(req.params.projectId).populate('createdBy');
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        // Check if project belongs to the current workspace
        if (project.workspace?.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Get user's role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (!userRole) {
            return res.status(403).json({ error: "Access denied to this workspace" });
        }
        // Both admins and members can view test runs for any project in the workspace
        // Get all tests for this project (non-trashed)
        const tests = await test_model_1.default.find({ project: req.params.projectId, trashed: { $ne: true } }).select('_id');
        const testIds = tests.map(t => t._id);
        // Fetch runs in a lean, lightweight query
        const runDocs = await testrun_model_1.default.find({ test: { $in: testIds }, trashed: { $ne: true } })
            .select('_id status browserUseStatus scheduledFor persona analysis test')
            .populate({ path: 'persona', select: 'name avatarUrl' })
            .lean();
        // Transform response
        const result = runDocs.map((tr) => ({
            _id: tr._id,
            personaName: tr.persona && typeof tr.persona === 'object' ? tr.persona.name : undefined,
            personaAvatarUrl: tr.persona && typeof tr.persona === 'object' ? tr.persona.avatarUrl : undefined,
            status: tr.status,
            browserUseStatus: tr.browserUseStatus,
            scheduledFor: tr.scheduledFor,
            analysis: tr.analysis,
            test: tr.test?.toString?.() || String(tr.test),
        }));
        // Sort newest-first using ObjectId timestamp
        const getTs = (id) => parseInt(String(id).substring(0, 8), 16) * 1000;
        result.sort((a, b) => getTs(b._id) - getTs(a._id));
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get project testruns');
    }
};
exports.getProjectTestruns = getProjectTestruns;
