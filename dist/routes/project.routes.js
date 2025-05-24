"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const project_controller_1 = require("../controllers/project.controller");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Create a new project
router.post("/", auth_1.requireAuth, project_controller_1.createProject);
// Get all projects (admin: all, member: own)
router.get("/", auth_1.requireAuth, project_controller_1.getProjects);
// Get a single project by ID
router.get("/:id", auth_1.requireAuth, project_controller_1.getProject);
// Update a project
router.patch("/:id", auth_1.requireAuth, project_controller_1.updateProject);
// Delete a project
router.delete("/:id", auth_1.requireAuth, project_controller_1.deleteProject);
exports.default = router;
