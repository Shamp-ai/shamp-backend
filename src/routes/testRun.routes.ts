import express from 'express';
import {
  startTest,
  chatWithAgent,
  stopTestRun,
  pauseTestRun,
  resumeTestRun,
  deleteTestRun,
  createTest,
  getTestRunStatus
} from '../controllers/test.controller';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

// Create a test
router.post('/', requireAuth, createTest);

// Start a test run
router.post('/start', requireAuth, startTest);
// Chat with agent about a test run
router.post('/chat', requireAuth, chatWithAgent);
// Cancel a running test run
router.patch('/:id/stop', requireAuth, stopTestRun);
router.patch('/:id/pause', requireAuth, pauseTestRun);
router.patch('/:id/resume', requireAuth, resumeTestRun);
// Delete a test run
router.delete('/:id', requireAuth, deleteTestRun);

// Get the status, artifacts, and analysis of a test run
router.get('/:id/status', requireAuth, getTestRunStatus);

export default router; 