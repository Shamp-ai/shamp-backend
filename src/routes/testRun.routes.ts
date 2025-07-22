import express from 'express';
import {
  startTestRun,
  chatWithAgent,
  stopTestRun,
  pauseTestRun,
  resumeTestRun,
  moveTestRunToTrash,
  deleteTestRun,
  getTestRun,
  getChatHistory,
  getSuccessfulTestRunsCount,
  getFailedTestRunsCount,
  getTestRunsCounts,
  getTestRunMedia,
  restoreTestRunFromTrash,
  getTestRuns,
  getTrashedTestRuns,
  emptyTestRunTrash,
} from '../controllers/testrun.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';
import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

const startRunSchema = z.object({
  testId: z.string().regex(objectIdRegex, 'Invalid test id'),
});

const chatSchema = z.object({
  message: z.string().min(1),
  testId: z.string().regex(objectIdRegex, 'Invalid test id').optional(),
  testRunId: z.string().regex(objectIdRegex, 'Invalid testRun id').optional(),
}).refine(data => data.testId || data.testRunId, { message: 'testId or testRunId is required', path: ['testId'] });

const router = express.Router();

// Analytics: combined test runs counts (requires workspace context) - optimized endpoint
router.get('/counts', requireWorkspaceAuth, getTestRunsCounts);

// Analytics: successful and failed test runs count (requires workspace context)
router.get('/count/successful', requireWorkspaceAuth, getSuccessfulTestRunsCount);
router.get('/count/failed', requireWorkspaceAuth, getFailedTestRunsCount);

// Get all test runs (non-trashed) (requires workspace context)
router.get('/', requireWorkspaceAuth, getTestRuns);

// Get all trashed test runs (requires workspace context)
router.get('/trashed', requireWorkspaceAuth, getTrashedTestRuns);

// Empty trash - permanently delete all trashed test runs (requires workspace context)
router.delete('/trash/empty', requireWorkspaceAuth, emptyTestRunTrash);

// Start a test run (requires workspace context)
router.post('/start', requireWorkspaceAuth, validateBody(startRunSchema), startTestRun);
// Chat with agent about a test run (requires workspace context)
router.post('/chat', requireWorkspaceAuth, validateBody(chatSchema), chatWithAgent);
// Cancel a running test run (requires workspace context)
router.patch('/:id/stop', requireWorkspaceAuth, validateParams(idParamSchema), stopTestRun);
router.patch('/:id/pause', requireWorkspaceAuth, validateParams(idParamSchema), pauseTestRun);
router.patch('/:id/resume', requireWorkspaceAuth, validateParams(idParamSchema), resumeTestRun);
// Move a test run to trash (soft delete) (requires workspace context)
router.patch('/:id/trash', requireWorkspaceAuth, validateParams(idParamSchema), moveTestRunToTrash);
// Delete a test run (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, validateParams(idParamSchema), deleteTestRun);

// Get the status, artifacts, and analysis of a test run (requires workspace context)
router.get('/:id', requireWorkspaceAuth, validateParams(idParamSchema), getTestRun);
// Get media (recordings, etc) for a test run (requires workspace context)
router.get('/:id/media', requireWorkspaceAuth, validateParams(idParamSchema), getTestRunMedia);

// Get chat history for a test or test run (requires workspace context)
router.get('/chat/history', requireWorkspaceAuth, getChatHistory);

// Restore a test run from trash (requires workspace context)
router.patch('/:id/restore', requireWorkspaceAuth, validateParams(idParamSchema), restoreTestRunFromTrash);

export default router; 