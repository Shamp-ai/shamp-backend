import { Router } from "express";
import { createTest, updateTest, getTests, getTest, deleteTest, moveTestToTrash, restoreTestFromTrash, duplicateTest, getTestAnalysisHistory, getTestsCount, searchTests, getTestRunsForTest, getTrashedTests, emptyTestTrash } from "../controllers/test.controller";
import { requireAuth, requireWorkspaceAuth } from "../middleware/auth";

const router = Router();

// Get total tests count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getTestsCount);

// Create a new test (requires workspace context)
router.post("/", requireWorkspaceAuth, createTest);

// Update a test (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, updateTest);

// Get all tests (requires workspace context)
router.get("/", requireWorkspaceAuth, getTests);

// Get trashed tests (requires workspace context)
router.get("/trashed", requireWorkspaceAuth, getTrashedTests);

// Empty trash - permanently delete all trashed tests (requires workspace context)
router.delete("/trash/empty", requireWorkspaceAuth, emptyTestTrash);

// Advanced search/filter/sort (requires workspace context)
router.get("/search", requireWorkspaceAuth, searchTests);

// Get a single test by ID (requires workspace context)
router.get("/:id", requireWorkspaceAuth, getTest);

// Delete a test (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, deleteTest);

// Move a test to trash (requires workspace context)
router.patch("/:id/trash", requireWorkspaceAuth, moveTestToTrash);

// Restore a trashed test (requires workspace context)
router.patch("/:id/restore", requireWorkspaceAuth, restoreTestFromTrash);

// Duplicate a test (requires workspace context)
router.post("/:id/duplicate", requireWorkspaceAuth, duplicateTest);

// Get full analysis history for a test (requires workspace context)
router.get("/:id/analysis-history", requireWorkspaceAuth, getTestAnalysisHistory);

// Get all testruns for a test (requires workspace context)
router.get('/:id/testruns', requireWorkspaceAuth, getTestRunsForTest);

export default router; 