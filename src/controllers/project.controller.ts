import { Request, Response } from "express";
import Project from "../models/project.model";

// Create a new project
export const createProject = async (req: Request, res: Response) => {
  try {
    const { name, description, url, testCredentials } = req.body;
    if (!name || !url) {
      return res.status(400).json({ error: "Project name and url are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.create({
      name,
      description,
      url,
      testCredentials,
      createdBy: req.user._id,
    });
    res.status(201).json(project);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all projects (admin and members: all)
export const getProjects = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const projects = await Project.find();
    res.json(projects);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get a single project by ID (admin and members: any)
export const getProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a project (admin and members: any)
export const updateProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const { name, description, url, testCredentials } = req.body;
    if (name !== undefined) project.name = name;
    if (description !== undefined) project.description = description;
    if (url !== undefined) project.url = url;
    if (testCredentials !== undefined) {
      project.testCredentials = {
        ...(project.testCredentials || {}),
        ...testCredentials
      };
    }
    await project.save();
    res.json(project);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a project (admin and members: any)
export const deleteProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    await project.deleteOne();
    res.json({ message: "Project deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 