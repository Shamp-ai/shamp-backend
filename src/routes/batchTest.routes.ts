import { Router } from 'express';
import { createBatchTest } from '../controllers/batchTest.controller';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { z } from 'zod';
import {
  getAllBatchTests,
  getBatchTestById,
  updateBatchTest,
  moveBatchTestToTrash,
  restoreBatchTestFromTrash,
  duplicateBatchTest,
  deleteBatchTest,
  getBatchTestAnalysisHistory,
  getTestRunsForBatchTest,
  getTrashedBatchTests,
  emptyBatchTestTrash
} from '../controllers/batchTest.controller';

const router = Router();

const objectIdRegex = /^[a-f\d]{24}$/i;

const createBatchTestSchema = z.object({
  project: z.string().regex(objectIdRegex),
  batchPersona: z.string().regex(objectIdRegex),
  test: z.string().regex(objectIdRegex),
});

const updateBatchTestSchema = z.object({
  batchPersona: z.string().regex(objectIdRegex).optional(),
  test: z.string().regex(objectIdRegex).optional(),
});

// POST /api/batchtests (requires workspace context)
router.post('/', requireWorkspaceAuth, validateBody(createBatchTestSchema), createBatchTest);

// GET all batch tests (requires workspace context)
router.get('/', requireWorkspaceAuth, getAllBatchTests);

// GET trashed batch tests (requires workspace context)
router.get('/trashed', requireWorkspaceAuth, getTrashedBatchTests);

// Empty trash - permanently delete all trashed batch tests (requires workspace context)
router.delete('/trash/empty', requireWorkspaceAuth, emptyBatchTestTrash);

// GET batch test by id (requires workspace context)
router.get('/:id', requireWorkspaceAuth, getBatchTestById);

// PARTIAL UPDATE batch test (requires workspace context)
router.patch('/:id', requireWorkspaceAuth, validateBody(updateBatchTestSchema), updateBatchTest);

// MOVE batch test to trash (requires workspace context)
router.post('/:id/trash', requireWorkspaceAuth, moveBatchTestToTrash);

// RESTORE batch test from trash (requires workspace context)
router.patch('/:id/restore', requireWorkspaceAuth, restoreBatchTestFromTrash);

// DUPLICATE batch test (requires workspace context)
router.post('/:id/duplicate', requireWorkspaceAuth, duplicateBatchTest);

// DELETE batch test (requires workspace context)
router.delete('/:id', requireWorkspaceAuth, deleteBatchTest);

// Get full analysis history for a batch test (requires workspace context)
router.get('/:id/analysis-history', requireWorkspaceAuth, getBatchTestAnalysisHistory);

// Get all test runs for a batch test (requires workspace context)
router.get('/:id/testruns', requireWorkspaceAuth, getTestRunsForBatchTest);

export default router; 