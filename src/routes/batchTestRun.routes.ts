import { Router } from 'express';
import { startBatchTestRuns, pauseBatchTestRuns, resumeBatchTestRuns, stopBatchTestRuns } from '../controllers/batchTestRun.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';
import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;
const startSchema = z.object({ batchTestId: z.string().regex(objectIdRegex) });
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

const router = Router();

// POST /api/batchtestruns/start
router.post('/start', requireWorkspaceAuth, validateBody(startSchema), startBatchTestRuns);

// Batch control routes
router.post('/:id/pause', requireWorkspaceAuth, validateParams(idParamSchema), pauseBatchTestRuns);
router.post('/:id/resume', requireWorkspaceAuth, validateParams(idParamSchema), resumeBatchTestRuns);
router.post('/:id/stop', requireWorkspaceAuth, validateParams(idParamSchema), stopBatchTestRuns);

export default router; 