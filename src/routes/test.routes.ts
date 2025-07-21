import { Router } from "express";
import { createTest, updateTest, getTests, getTest, deleteTest, moveTestToTrash, restoreTestFromTrash, duplicateTest, getTestAnalysisHistory, getTestsCount, searchTests, getTestRunsForTest, getTrashedTests, emptyTestTrash } from "../controllers/test.controller";
import { requireWorkspaceAuth } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { z } from "zod";

const objectIdRegex = /^[a-f\d]{24}$/i;

const testSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  project: z.string().regex(objectIdRegex, 'Invalid project id'),
  persona: z.string().regex(objectIdRegex, 'Invalid persona id'),
  browserViewportWidth: z.number().int().positive().optional(),
  browserViewportHeight: z.number().int().positive().optional(),
});

const testUpdateSchema = testSchema.partial();

const router = Router();

// Get total tests count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getTestsCount);

// Create a new test (requires workspace context)
router.post("/", requireWorkspaceAuth, validateBody(testSchema), createTest);

// Update a test (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, validateBody(testUpdateSchema), updateTest);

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