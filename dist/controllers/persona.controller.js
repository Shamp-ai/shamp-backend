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
exports.cancelPersonaCreation = exports.getPersonasCount = exports.uploadPersonaDocument = exports.deletePersona = exports.updatePersona = exports.getPersona = exports.getPersonas = exports.createPersona = void 0;
const persona_model_1 = __importDefault(require("../models/persona.model"));
const persona_service_1 = require("../services/persona.service");
const dicebear_service_1 = require("../services/dicebear.service");
const cloudinary_service_1 = require("../services/cloudinary.service");
const validation_1 = require("../utils/validation");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
const permissions_1 = require("../utils/permissions");
const openaiImage_service_1 = require("../services/openaiImage.service");
// Create a new persona
const createPersona = async (req, res) => {
    try {
        const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
        const capitalizedName = (0, validation_1.capitalizeName)(name);
        if (!capitalizedName || !description) {
            return res.status(400).json({ error: "Persona name and description are required." });
        }
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // ----- Billing: ensure workspace can create a persona -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, { featureId: 'personas' });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Persona creation limit reached', code: perm.code, balance: perm.balance });
            }
        }
        catch (permErr) {
            console.error('Billing checkPermission error (create persona):', permErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        // 1. Try OpenAI DALL·E 3 avatar; fall back to DiceBear SVG
        const personaData = { name: capitalizedName, gender, traits, background, description, goals, frustrations, preferredDevices };
        let avatarUrl = '';
        try {
            const avatarBuffer = await openaiImage_service_1.OpenAIImageService.generateAvatarBuffer(personaData);
            avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarBuffer(avatarBuffer, capitalizedName.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now(), 'jpg');
        }
        catch (uploadErr) {
            console.error('OpenAI avatar generation failed, falling back to DiceBear:', uploadErr);
            try {
                const avatarSvg = await dicebear_service_1.DicebearService.generateAvatarSvg(personaData);
                avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarSvg(avatarSvg, capitalizedName.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
            }
            catch (svgErr) {
                avatarUrl = '';
            }
        }
        // 3. Create persona with avatarUrl
        const persona = await persona_model_1.default.create({
            name: capitalizedName,
            description,
            goals,
            frustrations,
            traits,
            background,
            preferredDevices,
            gender,
            createdBy: req.user._id,
            workspace: req.workspaceId,
            avatarUrl,
        });
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
        }
        // Deduct 1 unit from personas quota (idempotent)
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'personas',
                value: 1,
                idempotencyKey: `persona_${persona._id}`,
            });
        }
        catch (usageErr) {
            console.error('Autumn trackUsage error (create persona):', usageErr);
        }
        res.status(201).json(persona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create persona');
    }
};
exports.createPersona = createPersona;
// Get all personas (admin and members: all)
const getPersonas = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get all personas for this workspace
        const workspacePersonas = await (0, permissions_1.getWorkspacePersonas)(req.workspaceId);
        const sortedPersonas = workspacePersonas.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        res.json(sortedPersonas);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch personas');
    }
};
exports.getPersonas = getPersonas;
// Get a single persona by ID (admin and members: any)
const getPersona = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const persona = await persona_model_1.default.findById(req.params.id).populate('createdBy');
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        // Prefer direct workspace linkage when available
        if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Legacy fallback using creator membership
        const creator = persona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        res.json(persona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch persona');
    }
};
exports.getPersona = getPersona;
// Update a persona (admin and members: any)
const updatePersona = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const persona = await persona_model_1.default.findById(req.params.id).populate('createdBy');
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        // Workspace check first
        if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const creator = persona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const { name, description, goals, frustrations, traits, background, preferredDevices, gender, regenerateAvatar } = req.body;
        if (name !== undefined)
            persona.name = name;
        if (description !== undefined)
            persona.description = description;
        if (goals !== undefined)
            persona.goals = goals;
        if (frustrations !== undefined)
            persona.frustrations = frustrations;
        if (traits !== undefined)
            persona.traits = traits;
        if (background !== undefined)
            persona.background = background;
        if (preferredDevices !== undefined)
            persona.preferredDevices = preferredDevices;
        if (gender !== undefined)
            persona.gender = gender;
        // Backfill workspace for legacy personas
        if (!persona.workspace) {
            persona.workspace = req.workspaceId;
        }
        // Optionally regenerate avatar if requested or if avatar missing
        if (regenerateAvatar) {
            const personaDataForAvatar = {
                name: persona.name,
                gender: persona.gender,
                traits: persona.traits,
                background: persona.background,
                description: persona.description,
                goals: persona.goals,
                frustrations: persona.frustrations,
                preferredDevices: persona.preferredDevices,
            };
            try {
                const buffer = await openaiImage_service_1.OpenAIImageService.generateAvatarBuffer(personaDataForAvatar);
                // delete old avatar
                if (persona.avatarUrl) {
                    const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
                    if (matches && matches[1]) {
                        await cloudinary_service_1.CloudinaryService.deleteAvatar(`personas/${matches[1]}`);
                    }
                }
                persona.avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarBuffer(buffer, persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now(), 'jpg');
            }
            catch (avatarErr) {
                try {
                    const svg = await dicebear_service_1.DicebearService.generateAvatarSvg(personaDataForAvatar);
                    if (persona.avatarUrl) {
                        const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
                        if (matches && matches[1]) {
                            await cloudinary_service_1.CloudinaryService.deleteAvatar(`personas/${matches[1]}`);
                        }
                    }
                    persona.avatarUrl = await cloudinary_service_1.CloudinaryService.uploadAvatarSvg(svg, persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
                }
                catch { }
            }
        }
        await persona.save();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('persona:updated', { ...persona.toObject(), workspace: req.workspaceId });
        }
        res.json(persona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update persona');
    }
};
exports.updatePersona = updatePersona;
// Delete a persona (admin and members: any)
const deletePersona = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const persona = await persona_model_1.default.findById(req.params.id).populate('createdBy');
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        // Workspace check first
        if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const creator = persona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Delete avatar from Cloudinary if exists
        if (persona.avatarUrl) {
            try {
                // Extract public ID from Cloudinary URL
                const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
                if (matches && matches[1]) {
                    const publicId = `personas/${matches[1]}`;
                    await cloudinary_service_1.CloudinaryService.deleteAvatar(publicId);
                }
            }
            catch (err) {
                // Log error but continue deletion
                console.error('Failed to delete avatar from Cloudinary:', err);
            }
        }
        // Before deleting persona, remove reference from any batch persona
        const BatchPersona = (await Promise.resolve().then(() => __importStar(require('../models/batchPersona.model')))).default;
        const batch = await BatchPersona.findOne({ personas: persona._id });
        if (batch) {
            batch.personas = batch.personas.filter((pid) => pid.toString() !== persona._id.toString());
            if (batch.personas.length === 0) {
                await batch.deleteOne();
                const ioDel = req.app.get('io');
                if (ioDel) {
                    ioDel.emit('batchPersona:deleted', { _id: batch._id.toString(), workspace: req.workspaceId });
                }
            }
            else {
                await batch.save();
                const ioUpdate = req.app.get('io');
                if (ioUpdate) {
                    ioUpdate.emit('batchPersona:updated', { ...batch.toObject(), workspace: req.workspaceId });
                }
            }
        }
        await persona.deleteOne();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('persona:deleted', { _id: req.params.id, workspace: req.workspaceId });
        }
        // Billing: refund 1 persona slot
        try {
            await (0, autumn_service_1.trackUsage)({
                workspaceId: req.workspaceId,
                featureId: 'personas',
                value: -1,
                idempotencyKey: `delpers_${persona._id}`,
            });
        }
        catch (refundErr) {
            console.error('Autumn trackUsage error (delete persona):', refundErr);
        }
        res.json({ message: "Persona deleted" });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete persona');
    }
};
exports.deletePersona = deletePersona;
const uploadPersonaDocument = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        if (!req.file) {
            return res.status(400).json({ error: "No file uploaded" });
        }
        const personas = await (0, persona_service_1.extractPersonasFromFile)(req.file.buffer, req.file.mimetype);
        if (!Array.isArray(personas) || !personas.length) {
            return res.status(400).json({ error: "No personas found in document" });
        }
        // ----- Billing: ensure workspace has enough quota for bulk personas -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'personas',
                requiredBalance: personas.length,
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Persona creation limit reached', code: perm.code, balance: perm.balance });
            }
        }
        catch (permErr) {
            console.error('Billing checkPermission error (upload personas):', permErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        // Pre-validate and create Persona documents
        const createdPersonas = [];
        const errors = [];
        const io = req.app.get('io');
        for (const [i, p] of personas.entries()) {
            if (!p.name || !p.description) {
                errors.push({ index: i, error: 'Missing required field: name or description', persona: p });
                continue;
            }
            try {
                const persona = await persona_model_1.default.create({
                    name: p.name,
                    description: p.description,
                    goals: p.goals,
                    frustrations: p.frustrations,
                    traits: p.traits,
                    background: p.background,
                    preferredDevices: p.preferredDevices,
                    gender: p.gender,
                    createdBy: req.user._id,
                    workspace: req.workspaceId,
                });
                createdPersonas.push(persona);
                // Emit real-time event for each created persona
                if (io) {
                    io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
                }
            }
            catch (err) {
                errors.push({ index: i, error: err.message, persona: p });
            }
        }
        // Deduct credits equal to successfully created personas
        try {
            if (createdPersonas.length > 0) {
                await (0, autumn_service_1.trackUsage)({
                    workspaceId: req.workspaceId,
                    featureId: 'personas',
                    value: createdPersonas.length,
                    idempotencyKey: `uploadpers_${Date.now()}_${req.user._id}`,
                });
            }
        }
        catch (usageErr) {
            console.error('Autumn trackUsage error (upload personas):', usageErr);
        }
        res.status(201).json({ created: createdPersonas, errors });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to upload persona document');
    }
};
exports.uploadPersonaDocument = uploadPersonaDocument;
// Get total personas count (analytics)
const getPersonasCount = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get all personas for this workspace
        const workspacePersonas = await (0, permissions_1.getWorkspacePersonas)(req.workspaceId);
        const count = workspacePersonas.length;
        res.json({ count });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get personas count');
    }
};
exports.getPersonasCount = getPersonasCount;
const cancelPersonaCreation = async (req, res) => {
    // This essentially performs the same work as deletePersona but is given a dedicated
    // semantic name so the client can explicitly call it when a streamed / progressive
    // persona-generation flow needs to be aborted.
    // We purposely keep the implementation separate to make future behavioural changes
    // (e.g. partial clean-up, different billing refund logic) easier.
    return (0, exports.deletePersona)(req, res);
};
exports.cancelPersonaCreation = cancelPersonaCreation;
