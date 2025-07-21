import { Router } from 'express';
import { createBatchPersona, getAllBatchPersonas, getBatchPersonaById, deleteBatchPersona, updateBatchPersonaName, cancelBatchPersonaCreation } from '../controllers/batchPersona.controller';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { z } from 'zod';

const createBatchPersonaSchema = z.object({
  count: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string().min(1),
  targetAudience: z.string().optional(),
  diversity: z.record(z.boolean()).optional(),
  requiredFields: z.array(z.string()).optional(),
  additionalContext: z.string().optional(),
});

const updateNameSchema = z.object({ name: z.string().min(1) });

const router = Router();

// POST /api/batchpersonas (requires workspace context)
router.post('/', requireWorkspaceAuth, validateBody(createBatchPersonaSchema), createBatchPersona);
// GET /api/batchpersonas (requires workspace context)
router.get('/', requireWorkspaceAuth, getAllBatchPersonas);
// GET /api/batchpersonas/:id (requires workspace context)
router.get('/:id', requireWorkspaceAuth, getBatchPersonaById);
// DELETE /api/batchpersonas/:id (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, deleteBatchPersona);
// POST /api/batchpersonas/:id/stop (requires workspace context)
router.post('/:id/stop', requireWorkspaceAuth, cancelBatchPersonaCreation);
// PATCH /api/batchpersonas/:id (requires workspace context)
router.patch('/:id', requireWorkspaceAuth, validateBody(updateNameSchema), updateBatchPersonaName);

export default router; 