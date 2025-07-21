"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const batchTestRun_controller_1 = require("../controllers/batchTestRun.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const objectIdRegex = /^[a-f\d]{24}$/i;
const startSchema = zod_1.z.object({ batchTestId: zod_1.z.string().regex(objectIdRegex) });
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const router = (0, express_1.Router)();
// POST /api/batchtestruns/start
router.post('/start', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(startSchema), batchTestRun_controller_1.startBatchTestRuns);
// Batch control routes
router.post('/:id/pause', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTestRun_controller_1.pauseBatchTestRuns);
router.post('/:id/resume', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTestRun_controller_1.resumeBatchTestRuns);
router.post('/:id/stop', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTestRun_controller_1.stopBatchTestRuns);
exports.default = router;
