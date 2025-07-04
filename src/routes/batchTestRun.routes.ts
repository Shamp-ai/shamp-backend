import { Router } from 'express';
import { startBatchTestRuns, pauseBatchTestRuns, resumeBatchTestRuns, stopBatchTestRuns } from '../controllers/batchTestRun.controller';
import { requireWorkspaceAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchtestruns/start
router.post('/start', requireWorkspaceAuth, startBatchTestRuns);

// Batch control routes
router.post('/:id/pause', requireWorkspaceAuth, pauseBatchTestRuns);
router.post('/:id/resume', requireWorkspaceAuth, resumeBatchTestRuns);
router.post('/:id/stop', requireWorkspaceAuth, stopBatchTestRuns);

export default router; 