"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const testrun_controller_1 = require("../controllers/testrun.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const startRunSchema = zod_1.z.object({
    testId: zod_1.z.string().regex(objectIdRegex, 'Invalid test id'),
});
const chatSchema = zod_1.z.object({
    message: zod_1.z.string().min(1),
    testId: zod_1.z.string().regex(objectIdRegex, 'Invalid test id').optional(),
    testRunId: zod_1.z.string().regex(objectIdRegex, 'Invalid testRun id').optional(),
}).refine(data => data.testId || data.testRunId, { message: 'testId or testRunId is required', path: ['testId'] });
const router = express_1.default.Router();
// Analytics: combined test runs counts (requires workspace context) - optimized endpoint
router.get('/counts', auth_1.requireWorkspaceAuth, testrun_controller_1.getTestRunsCounts);
// Analytics: successful and failed test runs count (requires workspace context)
router.get('/count/successful', auth_1.requireWorkspaceAuth, testrun_controller_1.getSuccessfulTestRunsCount);
router.get('/count/failed', auth_1.requireWorkspaceAuth, testrun_controller_1.getFailedTestRunsCount);
// Get all test runs (non-trashed) (requires workspace context)
router.get('/', auth_1.requireWorkspaceAuth, testrun_controller_1.getTestRuns);
// Get all trashed test runs (requires workspace context)
router.get('/trashed', auth_1.requireWorkspaceAuth, testrun_controller_1.getTrashedTestRuns);
// Empty trash - permanently delete all trashed test runs (requires workspace context)
router.delete('/trash/empty', auth_1.requireWorkspaceAuth, testrun_controller_1.emptyTestRunTrash);
// Start a test run (requires workspace context)
router.post('/start', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(startRunSchema), testrun_controller_1.startTestRun);
// Chat with agent about a test run (requires workspace context)
router.post('/chat', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(chatSchema), testrun_controller_1.chatWithAgent);
// Cancel a running test run (requires workspace context)
router.patch('/:id/stop', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.stopTestRun);
router.patch('/:id/pause', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.pauseTestRun);
router.patch('/:id/resume', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.resumeTestRun);
// Move a test run to trash (soft delete) (requires workspace context)
router.patch('/:id/trash', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.moveTestRunToTrash);
// Delete a test run (requires workspace context)
router.delete('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.deleteTestRun);
// Get the status, artifacts, and analysis of a test run (requires workspace context)
router.get('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.getTestRun);
// Get media (recordings, etc) for a test run (requires workspace context)
router.get('/:id/media', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.getTestRunMedia);
// Get chat history for a test or test run (requires workspace context)
router.get('/chat/history', auth_1.requireWorkspaceAuth, testrun_controller_1.getChatHistory);
// Restore a test run from trash (requires workspace context)
router.patch('/:id/restore', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testrun_controller_1.restoreTestRunFromTrash);
exports.default = router;
