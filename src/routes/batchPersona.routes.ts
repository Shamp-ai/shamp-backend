import { Router } from 'express';
import { createBatchPersona, getAllBatchPersonas, getBatchPersonaById, deleteBatchPersona, updateBatchPersonaName, cancelBatchPersonaCreation } from '../controllers/batchPersona.controller';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';
import { z } from 'zod';

const createBatchPersonaSchema = z.object({
  count: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string().min(1),
  targetAudience: z.string().optional(),
  // Expect a strict map of diversity keys -> boolean flags
  diversity: z.record(z.string(), z.boolean()).optional(),
  requiredFields: z.array(z.string()).optional(),
  additionalContext: z.string().optional(),
});

const updateNameSchema = z.object({ name: z.string().min(1) });

const router = Router();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

// POST /api/batchpersonas (requires workspace context)
router.post('/', requireWorkspaceAuth, validateBody(createBatchPersonaSchema), createBatchPersona);
// GET /api/batchpersonas (requires workspace context)
router.get('/', requireWorkspaceAuth, getAllBatchPersonas);
// GET /api/batchpersonas/:id (requires workspace context)
router.get('/:id', requireWorkspaceAuth, validateParams(idParamSchema), getBatchPersonaById);
// DELETE /api/batchpersonas/:id (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, validateParams(idParamSchema), deleteBatchPersona);
// POST /api/batchpersonas/:id/stop (requires workspace context)
router.post('/:id/stop', requireWorkspaceAuth, validateParams(idParamSchema), cancelBatchPersonaCreation);
// PATCH /api/batchpersonas/:id (requires workspace context)
router.patch('/:id', requireWorkspaceAuth, validateParams(idParamSchema), validateBody(updateNameSchema), updateBatchPersonaName);

export default router; 