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
  emptyTestRunTrash
} from '../controllers/testrun.controller';
import { requireWorkspaceAuth } from '../middleware/auth';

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
router.post('/start', requireWorkspaceAuth, startTestRun);
// Chat with agent about a test run (requires workspace context)
router.post('/chat', requireWorkspaceAuth, chatWithAgent);
// Cancel a running test run (requires workspace context)
router.patch('/:id/stop', requireWorkspaceAuth, stopTestRun);
router.patch('/:id/pause', requireWorkspaceAuth, pauseTestRun);
router.patch('/:id/resume', requireWorkspaceAuth, resumeTestRun);
// Move a test run to trash (soft delete) (requires workspace context)
router.patch('/:id/trash', requireWorkspaceAuth, moveTestRunToTrash);
// Delete a test run (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, deleteTestRun);

// Get the status, artifacts, and analysis of a test run (requires workspace context)
router.get('/:id', requireWorkspaceAuth, getTestRun);
// Get media (recordings, etc) for a test run (requires workspace context)
router.get('/:id/media', requireWorkspaceAuth, getTestRunMedia);

// Get chat history for a test or test run (requires workspace context)
router.get('/chat/history', requireWorkspaceAuth, getChatHistory);

// Restore a test run from trash (requires workspace context)
router.patch('/:id/restore', requireWorkspaceAuth, restoreTestRunFromTrash);

export default router; 