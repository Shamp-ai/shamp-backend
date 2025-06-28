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
import { requireAuth } from "../middleware/auth";

const router = Router();

// Get trashed projects
router.get("/trashed", requireAuth, getTrashedProjects);

// Empty trash - permanently delete all trashed projects
router.delete("/trash/empty", requireAuth, emptyProjectTrash);

// Get total projects count (analytics)
router.get("/count", requireAuth, getProjectsCount);
// Create a new project
router.post("/", requireAuth, createProject);
// Get all projects (admin: all, member: own)
router.get("/", requireAuth, getProjects);
// Get a single project by ID
router.get("/:id", requireAuth, getProject);
// Get all tests for a project
router.get("/:projectId/tests", requireAuth, getProjectTests);
// Get all testruns for a project
router.get("/:projectId/testruns", requireAuth, getProjectTestruns);
// Update a project
router.patch("/:id", requireAuth, updateProject);
// Move a project to trash (soft delete)
router.patch("/:id/trash", requireAuth, moveProjectToTrash);
// Restore a trashed project
router.patch("/:id/restore", requireAuth, restoreProjectFromTrash);
// Delete a project
router.delete("/:id", requireAuth, deleteProject);

export default router; 