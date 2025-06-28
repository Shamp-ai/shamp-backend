import { Router } from "express";
import { createTest, updateTest, getTests, getTest, deleteTest, moveTestToTrash, restoreTestFromTrash, duplicateTest, getTestAnalysisHistory, getTestsCount, searchTests, getTestRunsForTest, getTrashedTests, emptyTestTrash } from "../controllers/test.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// Get total tests count (analytics)
router.get("/count", requireAuth, getTestsCount);

// Create a new test
router.post("/", requireAuth, createTest);

// Update a test
router.patch("/:id", requireAuth, updateTest);

// Get all tests
router.get("/", requireAuth, getTests);

// Get trashed tests
router.get("/trashed", requireAuth, getTrashedTests);

// Empty trash - permanently delete all trashed tests
router.delete("/trash/empty", requireAuth, emptyTestTrash);

// Advanced search/filter/sort
router.get("/search", requireAuth, searchTests);

// Get a single test by ID
router.get("/:id", requireAuth, getTest);

// Delete a test
router.delete("/:id", requireAuth, deleteTest);

// Move a test to trash (soft delete)
router.patch("/:id/trash", requireAuth, moveTestToTrash);

// Restore a trashed test
router.patch("/:id/restore", requireAuth, restoreTestFromTrash);

// Duplicate a test
router.post("/:id/duplicate", requireAuth, duplicateTest);

// Get full analysis history for a test
router.get("/:id/analysis-history", requireAuth, getTestAnalysisHistory);

// Get all testruns for a test (non-trashed only)
router.get('/:id/testruns', requireAuth, getTestRunsForTest);

export default router; 