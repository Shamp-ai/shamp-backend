import { Router } from 'express';
import { createBatchTest } from '../controllers/batchTest.controller';
import { requireAuth } from '../middleware/auth';
import {
  getAllBatchTests,
  getBatchTestById,
  updateBatchTest,
  moveBatchTestToTrash,
  deleteBatchTest,
  analyzeBatchTestOutputs,
  getBatchTestAnalysisHistory
} from '../controllers/batchTest.controller';

const router = Router();

// POST /api/batchtests
router.post('/', requireAuth, createBatchTest);

// GET all batch tests
router.get('/', requireAuth, getAllBatchTests);

// GET batch test by id
router.get('/:id', requireAuth, getBatchTestById);

// PARTIAL UPDATE batch test
router.patch('/:id', requireAuth, updateBatchTest);

// MOVE batch test to trash
router.post('/:id/trash', requireAuth, moveBatchTestToTrash);

// DELETE batch test
router.delete('/:id', requireAuth, deleteBatchTest);

// Analyze all test runs for a batch test (aggregate analysis)
router.get('/:id/analyze-outputs', requireAuth, analyzeBatchTestOutputs);

// Get full analysis history for a batch test
router.get('/:id/analysis-history', requireAuth, getBatchTestAnalysisHistory);

export default router; 