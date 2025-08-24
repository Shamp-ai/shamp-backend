import { Router } from "express";
import {
  createProject,
  getProjects,
  getProject,
  updateProject,
  deleteProject,
  moveProjectToTrash,
  restoreProjectFromTrash,
  getProjectsCount,
  getTrashedProjects,
  getProjectTests,
  getProjectTestruns,
  emptyProjectTrash,
} from "../controllers/project.controller";
import { runProjectTests, pauseProjectTests, resumeProjectTests, stopProjectTests } from "../controllers/projectTests.controller";
import { requireWorkspaceAuth } from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import { z } from "zod";

const projectSchema = z.object({
  name: z.string().min(1),
  url: z.string().url(),
  description: z.string().optional(),
  authCredentials: z.record(z.string(), z.string()).optional(),
  paymentCredentials: z.record(z.string(), z.string()).optional(),
});

const projectUpdateSchema = projectSchema.partial();

const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });
const projectIdParamSchema = z.object({ projectId: z.string().regex(objectIdRegex, 'Invalid project id') });

const router = Router();

// Get trashed projects (requires workspace context)
router.get("/trashed", requireWorkspaceAuth, getTrashedProjects);

// Empty trash - permanently delete all trashed projects (requires workspace context)
router.delete("/trash/empty", requireWorkspaceAuth, emptyProjectTrash);

// Get total projects count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getProjectsCount);
// Create a new project (requires workspace context)
router.post("/", requireWorkspaceAuth, validateBody(projectSchema), createProject);
// Get all projects (requires workspace context)
router.get("/", requireWorkspaceAuth, getProjects);
// Get a single project by ID (requires workspace context)
router.get("/:id", requireWorkspaceAuth, validateParams(idParamSchema), getProject);
// Get all tests for a project (requires workspace context)
router.get("/:projectId/tests", requireWorkspaceAuth, validateParams(projectIdParamSchema), getProjectTests);
// Get all testruns for a project (requires workspace context)
router.get("/:projectId/testruns", requireWorkspaceAuth, validateParams(projectIdParamSchema), getProjectTestruns);

// Run all tests inside a project
router.post("/:projectId/run-tests", requireWorkspaceAuth, validateParams(projectIdParamSchema), runProjectTests);
// Pause running tests
router.patch("/:id/tests/pause", requireWorkspaceAuth, validateParams(idParamSchema), pauseProjectTests);
// Resume paused tests
router.patch("/:id/tests/resume", requireWorkspaceAuth, validateParams(idParamSchema), resumeProjectTests);
// Stop running/paused tests
router.patch("/:id/tests/stop", requireWorkspaceAuth, validateParams(idParamSchema), stopProjectTests);

// Update a project (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, validateParams(idParamSchema), validateBody(projectUpdateSchema), updateProject);
// Move a project to trash (requires workspace context)
router.patch("/:id/trash", requireWorkspaceAuth, validateParams(idParamSchema), moveProjectToTrash);
// Restore a trashed project (requires workspace context)
router.patch("/:id/restore", requireWorkspaceAuth, validateParams(idParamSchema), restoreProjectFromTrash);
// Delete a project (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, validateParams(idParamSchema), deleteProject);

export default router; 