import { Router } from "express";
import {
  createProject,
  getProjects,
  getProject,
  updateProject,
  deleteProject,
} from "../controllers/project.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// Create a new project
router.post("/", requireAuth, createProject);
// Get all projects (admin: all, member: own)
router.get("/", requireAuth, getProjects);
// Get a single project by ID
router.get("/:id", requireAuth, getProject);
// Update a project
router.patch("/:id", requireAuth, updateProject);
// Delete a project
router.delete("/:id", requireAuth, deleteProject);

export default router; 