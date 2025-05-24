"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteProject = exports.updateProject = exports.getProject = exports.getProjects = exports.createProject = void 0;
const project_model_1 = __importDefault(require("../models/project.model"));
// Create a new project
const createProject = async (req, res) => {
    try {
        const { name, description, url, testCredentials } = req.body;
        if (!name || !url) {
            return res.status(400).json({ error: "Project name and url are required." });
        }
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const project = await project_model_1.default.create({
            name,
            description,
            url,
            testCredentials,
            createdBy: req.user._id,
        });
        res.status(201).json(project);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.createProject = createProject;
// Get all projects (admin and members: all)
const getProjects = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const projects = await project_model_1.default.find();
        res.json(projects);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getProjects = getProjects;
// Get a single project by ID (admin and members: any)
const getProject = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const project = await project_model_1.default.findById(req.params.id);
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        res.json(project);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getProject = getProject;
// Update a project (admin and members: any)
const updateProject = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const project = await project_model_1.default.findById(req.params.id);
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        const { name, description, url, testCredentials } = req.body;
        if (name !== undefined)
            project.name = name;
        if (description !== undefined)
            project.description = description;
        if (url !== undefined)
            project.url = url;
        if (testCredentials !== undefined) {
            project.testCredentials = {
                ...(project.testCredentials || {}),
                ...testCredentials
            };
        }
        await project.save();
        res.json(project);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.updateProject = updateProject;
// Delete a project (admin and members: any)
const deleteProject = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const project = await project_model_1.default.findById(req.params.id);
        if (!project)
            return res.status(404).json({ error: "Project not found" });
        await project.deleteOne();
        res.json({ message: "Project deleted" });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.deleteProject = deleteProject;
