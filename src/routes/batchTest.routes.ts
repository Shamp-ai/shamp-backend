import { Router } from 'express';
import { createBatchTest } from '../controllers/batchTest.controller';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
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

// POST /api/batchtests (requires workspace context)
router.post('/', requireWorkspaceAuth, createBatchTest);

// GET all batch tests (requires workspace context)
router.get('/', requireWorkspaceAuth, getAllBatchTests);

// GET trashed batch tests (requires workspace context)
router.get('/trashed', requireWorkspaceAuth, getTrashedBatchTests);

// Empty trash - permanently delete all trashed batch tests (requires workspace context)
router.delete('/trash/empty', requireWorkspaceAuth, emptyBatchTestTrash);

// GET batch test by id (requires workspace context)
router.get('/:id', requireWorkspaceAuth, getBatchTestById);

// PARTIAL UPDATE batch test (requires workspace context)
router.patch('/:id', requireWorkspaceAuth, updateBatchTest);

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