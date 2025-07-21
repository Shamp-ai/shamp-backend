import { Router } from 'express';
import { startBatchTestRuns, pauseBatchTestRuns, resumeBatchTestRuns, stopBatchTestRuns } from '../controllers/batchTestRun.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;
const startSchema = z.object({ batchTestId: z.string().regex(objectIdRegex) });

const router = Router();

// POST /api/batchtestruns/start
router.post('/start', requireWorkspaceAuth, validateBody(startSchema), startBatchTestRuns);

// Batch control routes
router.post('/:id/pause', requireWorkspaceAuth, pauseBatchTestRuns);
router.post('/:id/resume', requireWorkspaceAuth, resumeBatchTestRuns);
router.post('/:id/stop', requireWorkspaceAuth, stopBatchTestRuns);

export default router; 