import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import { analyzeTestOutputs as analyzeTestOutputsService } from '../services/analysis.service';
import User from '../models/user.model';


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
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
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
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const allTests = await Test.find().populate('createdBy');
    const accessibleTests = [];
    for (const test of allTests) {
      const creator = test.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          accessibleTests.push(test);
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          accessibleTests.push(test);
        }
      }
    }
    res.json(accessibleTests);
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
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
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
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    test.trashed = true;
    await test.save();
    res.json({ message: "Test moved to trash", test });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update deleteTest to support an optional ?deleteTestRuns=true query parameter. If true, delete all test runs and their artifacts as before. If false or absent, only delete the test document itself.
export const deleteTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    if (deleteTestRuns) {
      // Delete all test runs and artifacts associated with this test
      const TestRun = (await import('../models/testrun.model')).default;
      const Artifact = (await import('../models/artifact.model')).default;
      const testRuns = await TestRun.find({ test: test._id });
      for (const testRun of testRuns) {
        await Artifact.deleteMany({ testRun: testRun._id });
        await testRun.deleteOne();
      }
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
    const test = await Test.findById(id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const latestAnalysis = await analyzeTestOutputsService(id);
    res.json(latestAnalysis);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getTestAnalysisHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    res.json(Array.isArray(test.analysis) ? test.analysis : []);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};


