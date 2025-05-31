import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import { analyzeTestOutputs as analyzeTestOutputsService } from '../services/analysis.service';


// Create a new test
export const createTest = async (req: Request, res: Response) => {
  try {
    const { name, description, project, persona } = req.body;
    if (!name || !project || !persona) {
      return res.status(400).json({ error: "Test name, project, and persona are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Check that project exists
    const projectDoc = await Project.findById(project);
    if (!projectDoc) {
      return res.status(404).json({ error: "Project not found" });
    }
    // Check that persona exists
    const personaDoc = await Persona.findById(persona);
    if (!personaDoc) {
      return res.status(404).json({ error: "Persona not found" });
    }
    // No ownership checks
    const test = await Test.create({
      name,
      description,
      project,
      persona,
      createdBy: req.user._id,
    });
    res.status(201).json(test);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Partially update a test (admin and members: any)
export const updateTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const { name, description, project, persona } = req.body;
    if (name !== undefined) test.name = name;
    if (description !== undefined) test.description = description;
    if (project !== undefined) test.project = project;
    if (persona !== undefined) test.persona = persona;
    await test.save();
    res.json(test);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all tests (admin and members: all)
export const getTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const tests = await Test.find();
    res.json(tests);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get a single test by ID (admin and members: any)
export const getTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id);
    if (!test) return res.status(404).json({ error: "Test not found" });
    res.json(test);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Move a test to trash (soft delete)
export const moveTestToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id);
    if (!test) return res.status(404).json({ error: "Test not found" });
    // Only allow admin or creator
    if (
      req.user.role !== 'admin' &&
      String(test.createdBy) !== String(req.user._id)
    ) {
      return res.status(403).json({ error: "Forbidden: Only an admin or the test creator can move this test to trash." });
    }
    test.trashed = true;
    await test.save();
    res.json({ message: "Test moved to trash", test });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update deleteTest to enforce admin/creator only
export const deleteTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id);
    if (!test) return res.status(404).json({ error: "Test not found" });
    // Only allow admin or creator
    if (
      req.user.role !== 'admin' &&
      String(test.createdBy) !== String(req.user._id)
    ) {
      return res.status(403).json({ error: "Forbidden: Only an admin or the test creator can delete this test." });
    }
    // Delete all test runs and artifacts associated with this test
    const TestRun = (await import('../models/testrun.model')).default;
    const Artifact = (await import('../models/artifact.model')).default;
    const testRuns = await TestRun.find({ test: test._id });
    for (const testRun of testRuns) {
      await Artifact.deleteMany({ testRun: testRun._id });
      await testRun.deleteOne();
    }
    await test.deleteOne();
    res.json({ message: "Test deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Analyze all test runs for a test (aggregate analysis)
export const analyzeTestOutputs = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const { id } = req.params;
    const result = await analyzeTestOutputsService(id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};


