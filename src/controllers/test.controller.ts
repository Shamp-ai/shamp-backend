import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";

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
    // If not admin, check that user owns the project and persona
    if (req.user.role !== "admin") {
      if (String(projectDoc.createdBy) !== String(req.user._id)) {
        return res.status(403).json({ error: "Forbidden: Not your project" });
      }
      if (String(personaDoc.createdBy) !== String(req.user._id)) {
        return res.status(403).json({ error: "Forbidden: Not your persona" });
      }
    }
    const test = await Test.create({
      name,
      description,
      project,
      persona,
      createdBy: req.user._id,
      artifacts: [],
      status: "pending",
    });
    res.status(201).json(test);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 