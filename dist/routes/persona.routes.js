"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const persona_controller_1 = require("../controllers/persona.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const PreferredDeviceEnum = zod_1.z.enum(["Desktop", "Tablet", "Mobile"]);
const personaSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().min(1),
    goals: zod_1.z.array(zod_1.z.string()).optional(),
    frustrations: zod_1.z.array(zod_1.z.string()).optional(),
    traits: zod_1.z.union([zod_1.z.record(zod_1.z.any()), zod_1.z.array(zod_1.z.string())]).optional(),
    background: zod_1.z.string().optional(),
    preferredDevices: zod_1.z.array(PreferredDeviceEnum).optional(),
    gender: zod_1.z.enum(["Male", "Female", "Prefer not to say"]).optional(),
});
const personaUpdateSchema = personaSchema.partial().extend({
    regenerateAvatar: zod_1.z.boolean().optional(),
});
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// Multer config: accept PDF, DOCX, CSV up to 5 MB
const upload = (0, multer_1.default)({
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter: (_req, file, cb) => {
        const allowed = [
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword',
            'text/csv',
            'application/csv',
            'text/plain'
        ];
        if (allowed.includes(file.mimetype))
            return cb(null, true);
        cb(new Error('Unsupported file type'));
    },
});
// Get total personas count (analytics - requires workspace context)
router.get("/count", auth_1.requireWorkspaceAuth, persona_controller_1.getPersonasCount);
// Upload persona document (PDF, DOCX, CSV) - requires workspace context
router.post("/upload-doc", auth_1.requireWorkspaceAuth, upload.single('file'), persona_controller_1.uploadPersonaDocument);
// Create a new persona - requires workspace context
router.post("/", auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(personaSchema), persona_controller_1.createPersona);
// Get all personas (requires workspace context)
router.get("/", auth_1.requireWorkspaceAuth, persona_controller_1.getPersonas);
// Get a single persona by ID (requires workspace context)
router.get("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), persona_controller_1.getPersona);
// Update a persona (requires workspace context)
router.patch("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(personaUpdateSchema), persona_controller_1.updatePersona);
// Delete a persona (requires workspace context)
router.delete("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), persona_controller_1.deletePersona);
// Stop/cancel an in-progress persona creation (requires workspace context)
router.post("/:id/stop", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), persona_controller_1.cancelPersonaCreation);
exports.default = router;
