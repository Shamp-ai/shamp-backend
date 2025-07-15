import { Router } from 'express';
import { generateRunNarration } from '../controllers/tts.controller';
import { requireWorkspaceAuth } from '../middleware/auth';

const router = Router();

// POST /api/tts/testrun/:id – generate & stream narration audio for a test run
router.post('/testrun/:id', requireWorkspaceAuth, generateRunNarration);

export default router; 