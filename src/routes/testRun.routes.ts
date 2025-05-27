import express from 'express';
import {
  startTest,
  startTestStream,
  chatWithAgent,
  cancelTestRun,
  deleteTestRun,
  createTest,
  startTest2
} from '../controllers/test.controller';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

// Create a test
router.post('/', requireAuth, createTest);

// Start a test run
router.post('/start', requireAuth, startTest);
router.post('/start2', requireAuth, startTest2);
// Start a test run with streaming
router.post('/start-stream', requireAuth, startTestStream);
// Chat with agent about a test run
router.post('/chat', requireAuth, chatWithAgent);
// Cancel a running test run
router.patch('/:id/cancel', requireAuth, cancelTestRun);
// Delete a test run
router.delete('/:id', requireAuth, deleteTestRun);

export default router; 