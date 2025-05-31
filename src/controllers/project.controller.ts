import { Request, Response } from "express";
import Project from "../models/project.model";
import { encrypt } from '../utils/crypto';

// Create a new project
export const createProject = async (req: Request, res: Response) => {
  try {
    const { name, description, url, authCredentials, paymentCredentials } = req.body;
    if (!name || !url) {
      return res.status(400).json({ error: "Project name and url are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Encrypt credentials if present
    let encryptedAuth: Record<string, string> | undefined = undefined;
    if (authCredentials && typeof authCredentials === 'object') {
      encryptedAuth = {};
      for (const [k, v] of Object.entries(authCredentials)) {
        if (typeof v === 'string') encryptedAuth[k] = encrypt(v);
      }
    }
    let encryptedPayment: Record<string, string> | undefined = undefined;
    if (paymentCredentials && typeof paymentCredentials === 'object') {
      encryptedPayment = {};
      for (const [k, v] of Object.entries(paymentCredentials)) {
        if (typeof v === 'string') encryptedPayment[k] = encrypt(v);
      }
    }
    const project = await Project.create({
      name,
      description,
      url,
      authCredentials: encryptedAuth,
      paymentCredentials: encryptedPayment,
      createdBy: req.user._id,
    });
    // Never return decrypted credentials
    const projectObj = project.toObject();
    projectObj.authCredentials = undefined;
    projectObj.paymentCredentials = undefined;
    res.status(201).json(projectObj);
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
    const { name, description, url, authCredentials, paymentCredentials } = req.body;
    if (name !== undefined) project.name = name;
    if (description !== undefined) project.description = description;
    if (url !== undefined) project.url = url;
    if (authCredentials !== undefined) {
      // Encrypt new/updated credentials
      const encryptedAuth: Record<string, string> = { ...project.authCredentials };
      for (const [k, v] of Object.entries(authCredentials)) {
        if (typeof v === 'string') encryptedAuth[k] = encrypt(v);
      }
      project.authCredentials = encryptedAuth;
    }
    if (paymentCredentials !== undefined) {
      const encryptedPayment: Record<string, string> = { ...project.paymentCredentials };
      for (const [k, v] of Object.entries(paymentCredentials)) {
        if (typeof v === 'string') encryptedPayment[k] = encrypt(v);
      }
      project.paymentCredentials = encryptedPayment;
    }
    await project.save();
    // Never return decrypted credentials
    const projectObj = project.toObject();
    projectObj.authCredentials = undefined;
    projectObj.paymentCredentials = undefined;
    res.json(projectObj);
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
    // Only allow admin or creator
    if (
      req.user.role !== 'admin' &&
      String(project.createdBy) !== String(req.user._id)
    ) {
      return res.status(403).json({ error: "Forbidden: Only an admin or the project creator can delete this project." });
    }

    // Delete all tests associated with the project
    const Test = (await import('../models/test.model')).default;
    const TestRun = (await import('../models/testrun.model')).default;
    const Artifact = (await import('../models/artifact.model')).default;

    const tests = await Test.find({ project: project._id });
    for (const test of tests) {
      // Delete all test runs for this test
      const testRuns = await TestRun.find({ test: test._id });
      for (const testRun of testRuns) {
        // Delete all artifacts for this test run
        await Artifact.deleteMany({ testRun: testRun._id });
        await testRun.deleteOne();
      }
      await test.deleteOne();
    }

    await project.deleteOne();
    res.json({ message: "Project deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Move a project to trash (soft delete)
export const moveProjectToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    // Only allow admin or creator
    if (
      req.user.role !== 'admin' &&
      String(project.createdBy) !== String(req.user._id)
    ) {
      return res.status(403).json({ error: "Forbidden: Only an admin or the project creator can move this project to trash." });
    }
    project.trashed = true;
    await project.save();
    res.json({ message: "Project moved to trash", project });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 