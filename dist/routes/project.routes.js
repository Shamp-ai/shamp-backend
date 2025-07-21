"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const project_controller_1 = require("../controllers/project.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const projectSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    url: zod_1.z.string().url(),
    description: zod_1.z.string().optional(),
    authCredentials: zod_1.z.record(zod_1.z.string()).optional(),
    paymentCredentials: zod_1.z.record(zod_1.z.string()).optional(),
});
const projectUpdateSchema = projectSchema.partial();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const projectIdParamSchema = zod_1.z.object({ projectId: zod_1.z.string().regex(objectIdRegex, 'Invalid project id') });
const router = (0, express_1.Router)();
// Get trashed projects (requires workspace context)
router.get("/trashed", auth_1.requireWorkspaceAuth, project_controller_1.getTrashedProjects);
// Empty trash - permanently delete all trashed projects (requires workspace context)
router.delete("/trash/empty", auth_1.requireWorkspaceAuth, project_controller_1.emptyProjectTrash);
// Get total projects count (analytics - requires workspace context)
router.get("/count", auth_1.requireWorkspaceAuth, project_controller_1.getProjectsCount);
// Create a new project (requires workspace context)
router.post("/", auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(projectSchema), project_controller_1.createProject);
// Get all projects (requires workspace context)
router.get("/", auth_1.requireWorkspaceAuth, project_controller_1.getProjects);
// Get a single project by ID (requires workspace context)
router.get("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), project_controller_1.getProject);
// Get all tests for a project (requires workspace context)
router.get("/:projectId/tests", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(projectIdParamSchema), project_controller_1.getProjectTests);
// Get all testruns for a project (requires workspace context)
router.get("/:projectId/testruns", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(projectIdParamSchema), project_controller_1.getProjectTestruns);
// Update a project (requires workspace context)
router.patch("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(projectUpdateSchema), project_controller_1.updateProject);
// Move a project to trash (requires workspace context)
router.patch("/:id/trash", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), project_controller_1.moveProjectToTrash);
// Restore a trashed project (requires workspace context)
router.patch("/:id/restore", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), project_controller_1.restoreProjectFromTrash);
// Delete a project (requires workspace context)
router.delete("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), project_controller_1.deleteProject);
exports.default = router;
