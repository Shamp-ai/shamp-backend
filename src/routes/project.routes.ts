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
import { requireWorkspaceAuth } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { z } from "zod";

const projectSchema = z.object({
  name: z.string().min(1),
  url: z.string().url(),
  description: z.string().optional(),
  authCredentials: z.record(z.string()).optional(),
  paymentCredentials: z.record(z.string()).optional(),
});

const projectUpdateSchema = projectSchema.partial();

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
router.get("/:id", requireWorkspaceAuth, getProject);
// Get all tests for a project (requires workspace context)
router.get("/:projectId/tests", requireWorkspaceAuth, getProjectTests);
// Get all testruns for a project (requires workspace context)
router.get("/:projectId/testruns", requireWorkspaceAuth, getProjectTestruns);
// Update a project (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, validateBody(projectUpdateSchema), updateProject);
// Move a project to trash (requires workspace context)
router.patch("/:id/trash", requireWorkspaceAuth, moveProjectToTrash);
// Restore a trashed project (requires workspace context)
router.patch("/:id/restore", requireWorkspaceAuth, restoreProjectFromTrash);
// Delete a project (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, deleteProject);

export default router; 