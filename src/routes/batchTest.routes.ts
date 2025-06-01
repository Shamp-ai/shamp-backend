import { Router } from 'express';
import { createBatchTest } from '../controllers/batchTest.controller';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchtests
router.post('/', requireAuth, createBatchTest);

export default router; 