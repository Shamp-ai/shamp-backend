import { Router } from 'express';
import { startBatchTestRuns } from '../controllers/batchTestRun.controller';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchtestruns/start
router.post('/start', requireAuth, startBatchTestRuns);

export default router; 