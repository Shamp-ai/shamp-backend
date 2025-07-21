"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const batchTest_controller_1 = require("../controllers/batchTest.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const batchTest_controller_2 = require("../controllers/batchTest.controller");
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const createBatchTestSchema = zod_1.z.object({
    project: zod_1.z.string().regex(objectIdRegex),
    batchPersona: zod_1.z.string().regex(objectIdRegex),
    test: zod_1.z.string().regex(objectIdRegex),
});
const updateBatchTestSchema = zod_1.z.object({
    batchPersona: zod_1.z.string().regex(objectIdRegex).optional(),
    test: zod_1.z.string().regex(objectIdRegex).optional(),
});
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// POST /api/batchtests (requires workspace context)
router.post('/', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(createBatchTestSchema), batchTest_controller_1.createBatchTest);
// GET all batch tests (requires workspace context)
router.get('/', auth_1.requireWorkspaceAuth, batchTest_controller_2.getAllBatchTests);
// GET trashed batch tests (requires workspace context)
router.get('/trashed', auth_1.requireWorkspaceAuth, batchTest_controller_2.getTrashedBatchTests);
// Empty trash - permanently delete all trashed batch tests (requires workspace context)
router.delete('/trash/empty', auth_1.requireWorkspaceAuth, batchTest_controller_2.emptyBatchTestTrash);
// GET batch test by id (requires workspace context)
router.get('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.getBatchTestById);
// PARTIAL UPDATE batch test (requires workspace context)
router.patch('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(updateBatchTestSchema), batchTest_controller_2.updateBatchTest);
// MOVE batch test to trash (requires workspace context)
router.post('/:id/trash', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.moveBatchTestToTrash);
// RESTORE batch test from trash (requires workspace context)
router.patch('/:id/restore', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.restoreBatchTestFromTrash);
// DUPLICATE batch test (requires workspace context)
router.post('/:id/duplicate', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.duplicateBatchTest);
// DELETE batch test (requires workspace context)
router.delete('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.deleteBatchTest);
// Get full analysis history for a batch test (requires workspace context)
router.get('/:id/analysis-history', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.getBatchTestAnalysisHistory);
// Get all test runs for a batch test (requires workspace context)
router.get('/:id/testruns', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), batchTest_controller_2.getTestRunsForBatchTest);
exports.default = router;
