"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const batchPersona_controller_1 = require("../controllers/batchPersona.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const createBatchPersonaSchema = zod_1.z.object({
    count: zod_1.z.number().int().positive(),
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().min(1),
    targetAudience: zod_1.z.string().optional(),
    diversity: zod_1.z.record(zod_1.z.boolean()).optional(),
    requiredFields: zod_1.z.array(zod_1.z.string()).optional(),
    additionalContext: zod_1.z.string().optional(),
});
const updateNameSchema = zod_1.z.object({ name: zod_1.z.string().min(1) });
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// POST /api/batchpersonas (requires workspace context)
router.post('/', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(createBatchPersonaSchema), batchPersona_controller_1.createBatchPersona);
// GET /api/batchpersonas (requires workspace context)
router.get('/', auth_1.requireWorkspaceAuth, batchPersona_controller_1.getAllBatchPersonas);
// GET /api/batchpersonas/:id (requires workspace context)
router.get('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchPersona_controller_1.getBatchPersonaById);
// DELETE /api/batchpersonas/:id (requires workspace context)
router.delete('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchPersona_controller_1.deleteBatchPersona);
// POST /api/batchpersonas/:id/stop (requires workspace context)
router.post('/:id/stop', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchPersona_controller_1.cancelBatchPersonaCreation);
// PATCH /api/batchpersonas/:id (requires workspace context)
router.patch('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(updateNameSchema), batchPersona_controller_1.updateBatchPersonaName);
exports.default = router;
