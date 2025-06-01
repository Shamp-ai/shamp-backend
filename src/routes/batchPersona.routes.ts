import { Router } from 'express';
import { createBatchPersona } from '../controllers/batchPersona.controller';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchpersonas
router.post('/', requireAuth, createBatchPersona);

export default router; 