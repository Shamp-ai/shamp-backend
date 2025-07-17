import { Router } from 'express';
import { createBatchPersona, getAllBatchPersonas, getBatchPersonaById, deleteBatchPersona, updateBatchPersonaName, cancelBatchPersonaCreation } from '../controllers/batchPersona.controller';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';

const router = Router();

// POST /api/batchpersonas (requires workspace context)
router.post('/', requireWorkspaceAuth, createBatchPersona);
// GET /api/batchpersonas (requires workspace context)
router.get('/', requireWorkspaceAuth, getAllBatchPersonas);
// GET /api/batchpersonas/:id (requires workspace context)
router.get('/:id', requireWorkspaceAuth, getBatchPersonaById);
// DELETE /api/batchpersonas/:id (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, deleteBatchPersona);
// POST /api/batchpersonas/:id/stop (requires workspace context)
router.post('/:id/stop', requireWorkspaceAuth, cancelBatchPersonaCreation);
// PATCH /api/batchpersonas/:id (requires workspace context)
router.patch('/:id', requireWorkspaceAuth, updateBatchPersonaName);

export default router; 