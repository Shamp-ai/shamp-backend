import { Router } from 'express';
import { createBatchPersona, getAllBatchPersonas, getBatchPersonaById, deleteBatchPersona, updateBatchPersonaName } from '../controllers/batchPersona.controller';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchpersonas
router.post('/', requireAuth, createBatchPersona);
// GET /api/batchpersonas
router.get('/', requireAuth, getAllBatchPersonas);
// GET /api/batchpersonas/:id
router.get('/:id', requireAuth, getBatchPersonaById);
// DELETE /api/batchpersonas/:id
router.delete('/:id', requireAuth, deleteBatchPersona);
// PATCH /api/batchpersonas/:id
router.patch('/:id', requireAuth, updateBatchPersonaName);

export default router; 