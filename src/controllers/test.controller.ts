import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import { runBrowserAgent } from "../services/laminar.service";
import Artifact from "../models/artifact.model";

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

// Start a test using Laminar Index
export const startTest = async (req: Request, res: Response) => {
  try {
    const { testId } = req.body;
    if (!testId) return res.status(400).json({ error: "testId is required" });

    // Fetch test, project, persona
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const project = await Project.findById(test.project);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const persona = await Persona.findById(test.persona);
    if (!persona) return res.status(404).json({ error: "Persona not found" });

    // Permission check
    if (req.user.role !== "admin") {
      if (String(test.createdBy) !== String(req.user._id)) {
        return res.status(403).json({ error: "Forbidden: Not your test" });
      }
      if (String(project.createdBy) !== String(req.user._id)) {
        return res.status(403).json({ error: "Forbidden: Not your project" });
      }
      if (String(persona.createdBy) !== String(req.user._id)) {
        return res.status(403).json({ error: "Forbidden: Not your persona" });
      }
    }

    // Set status to running
    test.status = "running";
    await test.save();

    // Build prompt
    let personaDesc = `${persona.name}`;
    if (persona.traits) personaDesc += ` (${JSON.stringify(persona.traits)})`;
    if (persona.goals && persona.goals.length) personaDesc += `. Goals: ${persona.goals.join(", ")}`;
    if (persona.frustrations && persona.frustrations.length) personaDesc += `. Frustrations: ${persona.frustrations.join(", ")}`;
    if (persona.background) personaDesc += `. Background: ${persona.background}`;
    if (persona.gender) personaDesc += `. Gender: ${persona.gender}`;
    if (persona.preferredDevices && persona.preferredDevices.length) personaDesc += `. Preferred devices: ${persona.preferredDevices.join(", ")}`;

    let loginStep = "";
    if (project.testCredentials && Object.keys(project.testCredentials).length) {
      loginStep = "Log in with the following credentials: " +
        Object.entries(project.testCredentials).map(([k, v]) => `${k}: ${v}`).join(", ") + ".";
    }

    const prompt = `
      You are ${personaDesc}.
      Go to ${project.url}.
      ${loginStep}
      Perform the following test: \"${test.name}\"${test.description ? ` - ${test.description}` : ""}.
    `;

    let laminarResult = null;
    let artifact = null;
    let errorDetails = null;
    try {
      laminarResult = await runBrowserAgent({ prompt });
      artifact = await Artifact.create({
        test: test._id,
        type: "session",
        url: laminarResult.traceUrl || "",
        metadata: {
          laminarTraceId: laminarResult.traceId,
          laminarResult: laminarResult.result,
        },
        createdBy: req.user._id,
      });
      test.artifacts.push(artifact._id);
      test.status = "completed";
      await test.save();
    } catch (err) {
      errorDetails = (err as Error).message;
      // Even on failure, create an artifact with error info
      artifact = await Artifact.create({
        test: test._id,
        type: "session",
        url: (laminarResult && laminarResult.traceUrl) || "",
        metadata: {
          laminarTraceId: laminarResult && laminarResult.traceId,
          laminarResult: laminarResult && laminarResult.result,
          error: errorDetails,
        },
        createdBy: req.user._id,
      });
      test.artifacts.push(artifact._id);
      test.status = "failed";
      await test.save();
      return res.status(500).json({
        error: "Laminar agent failed",
        details: errorDetails,
        artifact,
        status: test.status,
      });
    }

    res.json({
      message: "Test started.",
      laminarResult: laminarResult.result,
      artifact,
      status: test.status,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 