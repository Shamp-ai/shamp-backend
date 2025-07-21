"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancelBatchPersonaCreation = exports.updateBatchPersonaName = exports.deleteBatchPersona = exports.getBatchPersonaById = exports.getAllBatchPersonas = exports.createBatchPersona = void 0;
const batchPersona_service_1 = require("../services/batchPersona.service");
const validation_1 = require("../utils/validation");
const mongoose_1 = __importDefault(require("mongoose"));
const batchPersona_model_1 = __importDefault(require("../models/batchPersona.model"));
const cloudinary_service_1 = require("../services/cloudinary.service");
const persona_model_1 = __importDefault(require("../models/persona.model"));
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
const createBatchPersona = async (req, res) => {
    try {
        const { count, name, description, targetAudience, diversity, requiredFields, additionalContext } = req.body;
        const capitalizedName = (0, validation_1.capitalizeName)(name);
        if (!count || !capitalizedName || !description) {
            return res.status(400).json({ error: 'count, name, and description are required.' });
        }
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // ----- Billing: feature-flag check for batch persona creation (boolean) -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'batch_personas', // boolean feature – no balance deduction
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Batch persona creation feature not available on current plan', code: perm.code });
            }
        }
        catch (billErr) {
            console.error('Billing check failed (createBatchPersona):', billErr);
            return res.status(500).json({ error: 'Billing check failed' });
        }
        const batchPersona = await (0, batchPersona_service_1.generateBatchPersona)({
            count,
            name: capitalizedName,
            description,
            targetAudience,
            diversity,
            requiredFields,
            additionalContext,
            createdBy: new mongoose_1.default.Types.ObjectId(req.user._id),
            workspace: new mongoose_1.default.Types.ObjectId(req.workspaceId),
        });
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchPersona:created', { ...batchPersona.toObject(), workspace: req.workspaceId });
            // Emit persona:created for each persona in the batch
            if (Array.isArray(batchPersona.personas)) {
                // Populate personas if not already
                const personaDocs = await persona_model_1.default.find({ _id: { $in: batchPersona.personas } });
                personaDocs.forEach(persona => {
                    io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
                });
            }
        }
        res.status(201).json(batchPersona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create batch persona');
    }
};
exports.createBatchPersona = createBatchPersona;
const getAllBatchPersonas = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Get all batch personas for this workspace
        const workspaceBatchPersonas = await (0, permissions_1.getWorkspaceBatchPersonas)(req.workspaceId);
        // Populate and sort
        await batchPersona_model_1.default.populate(workspaceBatchPersonas, [
            { path: 'personas' },
            { path: 'createdBy' }
        ]);
        const sortedBatchPersonas = workspaceBatchPersonas.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        res.json(sortedBatchPersonas);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch batch personas');
    }
};
exports.getAllBatchPersonas = getAllBatchPersonas;
const getBatchPersonaById = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        const batchPersona = await batchPersona_model_1.default.findById(id).populate('personas').populate('createdBy');
        if (!batchPersona) {
            return res.status(404).json({ error: 'BatchPersona not found' });
        }
        // Workspace check first
        if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Legacy fallback
        const creator = batchPersona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        res.json(batchPersona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch batch persona');
    }
};
exports.getBatchPersonaById = getBatchPersonaById;
const deleteBatchPersona = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        const batchPersona = await batchPersona_model_1.default.findById(id).populate({ path: 'personas' }).populate('createdBy');
        if (!batchPersona) {
            return res.status(404).json({ error: 'BatchPersona not found' });
        }
        // Workspace check first
        if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const creator = batchPersona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Delete avatars from Cloudinary for all personas in the batch and delete persona documents
        const deletedPersonaIds = [];
        if (Array.isArray(batchPersona.personas)) {
            for (const persona of batchPersona.personas) {
                // Delete avatar from Cloudinary if exists
                const avatarUrl = typeof persona === 'object' && persona !== null && 'avatarUrl' in persona
                    ? persona.avatarUrl
                    : undefined;
                if (avatarUrl) {
                    try {
                        const matches = avatarUrl.match(/\/personas\/([^\.\/]+)\./);
                        if (matches && matches[1]) {
                            const publicId = `personas/${matches[1]}`;
                            await cloudinary_service_1.CloudinaryService.deleteAvatar(publicId);
                        }
                    }
                    catch (err) {
                        console.error('Failed to delete avatar from Cloudinary:', err);
                    }
                }
                // Always delete persona document by ID
                const personaId = typeof persona === 'object' && persona !== null && '_id' in persona
                    ? persona._id
                    : persona;
                try {
                    await persona_model_1.default.findByIdAndDelete(personaId);
                    deletedPersonaIds.push(personaId.toString());
                }
                catch (err) {
                    console.error('Failed to delete persona document:', err);
                }
            }
        }
        await batchPersona.deleteOne();
        // Emit Socket.IO event for real-time updates
        const io = req.app.get('io');
        if (io) {
            io.emit('batchPersona:deleted', { _id: id, workspace: req.workspaceId });
            // Emit persona:deleted for each deleted persona
            deletedPersonaIds.forEach(personaId => {
                io.emit('persona:deleted', { _id: personaId, workspace: req.workspaceId });
            });
        }
        res.json({ success: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete batch persona');
    }
};
exports.deleteBatchPersona = deleteBatchPersona;
const updateBatchPersonaName = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        const { name } = req.body;
        if (!name) {
            return res.status(400).json({ error: 'name is required.' });
        }
        const capitalizedName = (0, validation_1.capitalizeName)(name);
        const batchPersona = await batchPersona_model_1.default.findById(id).populate('createdBy');
        if (!batchPersona) {
            return res.status(404).json({ error: 'BatchPersona not found' });
        }
        // Workspace check first
        if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const creator = batchPersona.createdBy;
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        batchPersona.name = capitalizedName;
        await batchPersona.save();
        // Repopulate personas so client receives avatars and full data
        await batchPersona.populate('personas');
        const io = req.app.get('io');
        if (io) {
            io.emit('batchPersona:updated', { ...batchPersona.toObject(), workspace: req.workspaceId });
        }
        res.json(batchPersona);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update batch persona');
    }
};
exports.updateBatchPersonaName = updateBatchPersonaName;
const cancelBatchPersonaCreation = async (req, res) => {
    // Same logic as deletion but exposed via a clearer endpoint for cancelling an in-progress batch creation.
    return (0, exports.deleteBatchPersona)(req, res);
};
exports.cancelBatchPersonaCreation = cancelBatchPersonaCreation;
