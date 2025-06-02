import { Router } from 'express';
import { startBatchTestRuns, pauseBatchTestRuns, resumeBatchTestRuns, stopBatchTestRuns } from '../controllers/batchTestRun.controller';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchtestruns/start
router.post('/start', requireAuth, startBatchTestRuns);

// Batch control routes
router.post('/:id/pause', requireAuth, pauseBatchTestRuns);
router.post('/:id/resume', requireAuth, resumeBatchTestRuns);
router.post('/:id/stop', requireAuth, stopBatchTestRuns);

export default router; 