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
  getTestRunMedia,
  restoreTestRunFromTrash,
  getTestRuns,
  getTrashedTestRuns,
  emptyTestRunTrash
} from '../controllers/testrun.controller';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

// Analytics: successful and failed test runs count
router.get('/count/successful', requireAuth, getSuccessfulTestRunsCount);
router.get('/count/failed', requireAuth, getFailedTestRunsCount);

// Get all test runs (non-trashed)
router.get('/', requireAuth, getTestRuns);

// Get all trashed test runs
router.get('/trashed', requireAuth, getTrashedTestRuns);

// Empty trash - permanently delete all trashed test runs
router.delete('/trash/empty', requireAuth, emptyTestRunTrash);

// Start a test run
router.post('/start', requireAuth, startTestRun);
// Chat with agent about a test run
router.post('/chat', requireAuth, chatWithAgent);
// Cancel a running test run
router.patch('/:id/stop', requireAuth, stopTestRun);
router.patch('/:id/pause', requireAuth, pauseTestRun);
router.patch('/:id/resume', requireAuth, resumeTestRun);
// Move a test run to trash (soft delete)
router.patch('/:id/trash', requireAuth, moveTestRunToTrash);
// Delete a test run
router.delete('/:id', requireAuth, deleteTestRun);

// Get the status, artifacts, and analysis of a test run
router.get('/:id', requireAuth, getTestRun);
// Get media (recordings, etc) for a test run
router.get('/:id/media', requireAuth, getTestRunMedia);

// Get chat history for a test or test run
router.get('/chat/history', requireAuth, getChatHistory);

// Restore a test run from trash
router.patch('/:id/restore', requireAuth, restoreTestRunFromTrash);

export default router; 