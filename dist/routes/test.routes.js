"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const test_controller_1 = require("../controllers/test.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const testSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().min(1),
    project: zod_1.z.string().regex(objectIdRegex, 'Invalid project id'),
    persona: zod_1.z.string().regex(objectIdRegex, 'Invalid persona id'),
    browserViewportWidth: zod_1.z.number().int().positive().optional(),
    browserViewportHeight: zod_1.z.number().int().positive().optional(),
});
const testUpdateSchema = testSchema.partial();
const router = (0, express_1.Router)();
// Get total tests count (analytics - requires workspace context)
router.get("/count", auth_1.requireWorkspaceAuth, test_controller_1.getTestsCount);
// Create a new test (requires workspace context)
router.post("/", auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(testSchema), test_controller_1.createTest);
// Update a test (requires workspace context)
router.patch("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(testUpdateSchema), test_controller_1.updateTest);
// Get all tests (requires workspace context)
router.get("/", auth_1.requireWorkspaceAuth, test_controller_1.getTests);
// Get trashed tests (requires workspace context)
router.get("/trashed", auth_1.requireWorkspaceAuth, test_controller_1.getTrashedTests);
// Empty trash - permanently delete all trashed tests (requires workspace context)
router.delete("/trash/empty", auth_1.requireWorkspaceAuth, test_controller_1.emptyTestTrash);
// Advanced search/filter/sort (requires workspace context)
router.get("/search", auth_1.requireWorkspaceAuth, test_controller_1.searchTests);
// Get a single test by ID (requires workspace context)
router.get("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.getTest);
// Delete a test (requires workspace context)
router.delete("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.deleteTest);
// Move a test to trash (requires workspace context)
router.patch("/:id/trash", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.moveTestToTrash);
// Restore a trashed test (requires workspace context)
router.patch("/:id/restore", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.restoreTestFromTrash);
// Duplicate a test (requires workspace context)
router.post("/:id/duplicate", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.duplicateTest);
// Get full analysis history for a test (requires workspace context)
router.get("/:id/analysis-history", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.getTestAnalysisHistory);
// Get all testruns for a test (requires workspace context)
router.get('/:id/testruns', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), test_controller_1.getTestRunsForTest);
exports.default = router;
