import { Router } from 'express';
import { generateRunNarration } from '../controllers/tts.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { ttsRateLimiter } from '../middleware/ttsRateLimiter';
import { validateParams } from '../middleware/validate';
import { z } from 'zod';
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

const router = Router();

// POST /api/tts/testrun/:id – generate & stream narration audio for a test run
router.post('/testrun/:id', requireWorkspaceAuth, validateParams(idParamSchema), ttsRateLimiter, generateRunNarration);

export default router; 