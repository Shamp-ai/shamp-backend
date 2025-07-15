import { Router } from 'express';
import { generateRunNarration } from '../controllers/tts.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { ttsRateLimiter } from '../middleware/ttsRateLimiter';

const router = Router();

// POST /api/tts/testrun/:id – generate & stream narration audio for a test run
router.post('/testrun/:id', requireWorkspaceAuth, ttsRateLimiter, generateRunNarration);

export default router; 