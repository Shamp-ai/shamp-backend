import { Router } from "express";
import { createTest, updateTest, getTests, getTest, deleteTest, moveTestToTrash, restoreTestFromTrash, duplicateTest, getTestAnalysisHistory, getTestsCount, searchTests, getTestRunsForTest, getTrashedTests, emptyTestTrash } from "../controllers/test.controller";
import { requireWorkspaceAuth } from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import { z } from "zod";

const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

const fileSchema = z.object({
  fileName: z.string().min(1),
  contentType: z.string().min(1),
  // Base64-encoded string for new uploads; optional when referencing existing files
  data: z.string().min(1).optional(),
});

const testSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  descriptionBlocks: z.any().optional(),
  project: z.string().regex(objectIdRegex, 'Invalid project id'),
  persona: z.string().regex(objectIdRegex, 'Invalid persona id'),
  browserViewportWidth: z.number().int().positive().optional(),
  browserViewportHeight: z.number().int().positive().optional(),
  files: z.array(fileSchema).max(50).optional(),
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
router.get("/:id", requireWorkspaceAuth, validateParams(idParamSchema), getTest);

// Delete a test (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, validateParams(idParamSchema), deleteTest);

// Move a test to trash (requires workspace context)
router.patch("/:id/trash", requireWorkspaceAuth, validateParams(idParamSchema), moveTestToTrash);

// Restore a trashed test (requires workspace context)
router.patch("/:id/restore", requireWorkspaceAuth, validateParams(idParamSchema), restoreTestFromTrash);

// Duplicate a test (requires workspace context)
router.post("/:id/duplicate", requireWorkspaceAuth, validateParams(idParamSchema), duplicateTest);

// Get full analysis history for a test (requires workspace context)
router.get("/:id/analysis-history", requireWorkspaceAuth, validateParams(idParamSchema), getTestAnalysisHistory);

// Get all testruns for a test (requires workspace context)
router.get('/:id/testruns', requireWorkspaceAuth, validateParams(idParamSchema), getTestRunsForTest);

export default router; 