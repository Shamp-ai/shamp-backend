import { Router } from 'express';
import { createBatchTest } from '../controllers/batchTest.controller';
import { requireAuth } from '../middleware/auth';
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

// POST /api/batchtests
router.post('/', requireAuth, createBatchTest);

// GET all batch tests
router.get('/', requireAuth, getAllBatchTests);

// GET trashed batch tests
router.get('/trashed', requireAuth, getTrashedBatchTests);

// Empty trash - permanently delete all trashed batch tests
router.delete('/trash/empty', requireAuth, emptyBatchTestTrash);

// GET batch test by id
router.get('/:id', requireAuth, getBatchTestById);

// PARTIAL UPDATE batch test
router.patch('/:id', requireAuth, updateBatchTest);

// MOVE batch test to trash
router.post('/:id/trash', requireAuth, moveBatchTestToTrash);

// RESTORE batch test from trash
router.patch('/:id/restore', requireAuth, restoreBatchTestFromTrash);

// DUPLICATE batch test
router.post('/:id/duplicate', requireAuth, duplicateBatchTest);

// DELETE batch test
router.delete('/:id', requireAuth, deleteBatchTest);

// Get full analysis history for a batch test
router.get('/:id/analysis-history', requireAuth, getBatchTestAnalysisHistory);

// Get all test runs for a batch test
router.get('/:id/testruns', requireAuth, getTestRunsForBatchTest);

export default router; 