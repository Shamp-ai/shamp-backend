import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import User from '../models/user.model';
import TestRun from '../models/testrun.model';
import { generateEmbedding } from '../services/embedding.service';

// Create a new test
export const createTest = async (req: Request, res: Response) => {
  try {
    const { name, description, project, persona, browserViewportWidth, browserViewportHeight } = req.body;
    if (!name || !description || !project || !persona) {
      return res.status(400).json({ error: "Test name, description, project, and persona are required." });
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
    // Fetch workspace default maxAgentSteps
    let maxAgentSteps = 50;
    try {
      const WorkspaceSettings = (await import('../models/workspaceSettings.model')).default;
      const rootAdminId = (req.user as any).invitedBy ? (req.user as any).invitedBy.toString() : req.user._id.toString();
      const ws = await WorkspaceSettings.findOne({ adminId: rootAdminId });
      if (ws) maxAgentSteps = ws.maxAgentStepsDefault;
    } catch {}

    // Build text used for embedding
    const embeddingTextParts = [name, description];
    if (projectDoc && projectDoc.name) embeddingTextParts.push(projectDoc.name);
    const embeddingVector = await generateEmbedding(embeddingTextParts.filter(Boolean).join('\n'));

    // No ownership checks
    const test = await Test.create({
      name,
      description,
      project,
      personas: [persona],
      createdBy: req.user._id,
      browserViewportWidth,
      browserViewportHeight,
      maxAgentSteps,
      embedding: embeddingVector,
    });
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('test:created', test);
    }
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
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const { name, description, project, persona, browserViewportWidth, browserViewportHeight } = req.body;

    // Allow partial updates: only update fields that are present
    if (name !== undefined) test.name = name;
    if (description !== undefined) test.description = description;
    if (project !== undefined) test.project = project;
    if (persona !== undefined) {
      // If personas array does not exist, initialize it
      if (!Array.isArray(test.personas)) test.personas = [];
      // Remove if already present (to avoid duplicates)
      test.personas = test.personas.filter((p: any) => String(p) !== String(persona));
      // Unshift new persona to the front
      test.personas.unshift(persona);
    }
    if (browserViewportWidth !== undefined) test.browserViewportWidth = browserViewportWidth;
    if (browserViewportHeight !== undefined) test.browserViewportHeight = browserViewportHeight;

    // If name, description or project changed, regenerate embedding
    const needsEmbeddingUpdate = name !== undefined || description !== undefined || project !== undefined;
    if (needsEmbeddingUpdate) {
      const projectName = (await Project.findById(test.project))?.name || '';
      const embeddingVector = await generateEmbedding([
        test.name,
        test.description,
        projectName,
      ].filter(Boolean).join('\n'));
      test.embedding = embeddingVector;
    }

    await test.save();

    // Populate project and personas so the response contains names for immediate UI use
    await test.populate('project', 'name');
    await test.populate('personas', 'name');

    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('test:updated', test);
    }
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
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    // Fetch only tests that are not trashed
    const allTests = await Test.find({ trashed: { $ne: true } })
      .populate('createdBy')
      .populate('project', 'name')
      .populate('personas', 'name')
      .populate({ path: 'runs', select: 'status' });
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
    // Build detailed response objects for each accessible test
    const detailedTests = await Promise.all(accessibleTests.map(async (testDoc: any) => {
      // Compute run counts
      const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
        TestRun.countDocuments({ test: testDoc._id, status: 'succeeded' }),
        TestRun.countDocuments({ test: testDoc._id, status: 'failed' }),
        TestRun.countDocuments({ test: testDoc._id }),
      ]);

      const creator = testDoc.createdBy as any;
      const creatorSafe = creator ? {
        name: `${creator.firstName} ${creator.lastName}`.trim(),
        role: creator.role,
      } : null;

      return {
        _id: testDoc._id,
        name: testDoc.name,
        description: testDoc.description,
        project: testDoc.project ? { _id: (testDoc.project as any)._id, name: (testDoc.project as any).name } : null,
        persona: (() => {
          if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
            const p:any = testDoc.personas[0];
            return p ? { _id: p._id, name: p.name } : null;
          }
          if (testDoc.persona) {
            return { _id: (testDoc.persona as any)._id, name: (testDoc.persona as any).name };
          }
          return null;
        })(),
        personas: (()=>{
          if (Array.isArray(testDoc.personas)) {
            return (testDoc.personas as any[]).map(p=>p && ({ _id: p._id, name: p.name })).filter(Boolean);
          }
          return [];
        })(),
        personaNames: (()=>{
          if (Array.isArray(testDoc.personas)) {
            return (testDoc.personas as any[]).map(p=>p && p.name).filter(Boolean);
          }
          return [];
        })(),
        successfulRuns,
        failedRuns,
        totalRuns,
        analysis: testDoc.analysis,
        // Include viewport fields so clients can derive device type
        browserViewportWidth: testDoc.browserViewportWidth,
        browserViewportHeight: testDoc.browserViewportHeight,
        createdBy: creatorSafe,
        createdAt: testDoc.createdAt,
        updatedAt: testDoc.updatedAt,
      };
    }));

    // Pagination
    const pageNum = parseInt(String(req.query.page || '1'), 10);
    const lim = parseInt(String(req.query.limit || '25'), 10);
    const total = detailedTests.length;
    const start = (pageNum - 1) * lim;
    const paged = detailedTests.sort((a,b)=> new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).slice(start, start + lim);

    res.json({ total, page: pageNum, limit: lim, data: paged });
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
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const test = await Test.findById(req.params.id)
      .populate('createdBy')
      .populate('project', 'name')
      .populate('personas', 'name');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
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
    // Compute run counts
    const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
      TestRun.countDocuments({ test: req.params.id, status: 'succeeded' }),
      TestRun.countDocuments({ test: req.params.id, status: 'failed' }),
      TestRun.countDocuments({ test: req.params.id }),
    ]);

    const creatorSafe = creator ? {
      name: `${creator.firstName} ${creator.lastName}`.trim(),
      role: creator.role,
    } : null;

    const personasArr = Array.isArray(test.personas)
      ? (test.personas as any[]).map(p => p && ({ _id: p._id, name: p.name })).filter(Boolean)
      : [];
    const personaNames = personasArr.map(p => p.name);

    const response = {
      _id: test._id,
      name: test.name,
      description: test.description,
      project: test.project ? { _id: (test.project as any)._id, name: (test.project as any).name } : null,
      personaNames,
      personas: personasArr,
      successfulRuns,
      failedRuns,
      totalRuns,
      analysis: test.analysis?.sort((a,b)=> new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      browserViewportWidth: test.browserViewportWidth,
      browserViewportHeight: test.browserViewportHeight,
      createdBy: creatorSafe,
      createdAt: test.createdAt,
      updatedAt: test.updatedAt,
    };

    res.json(response);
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
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    test.trashed = true;
    await test.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('test:trashed', test);
    }
    res.json({ message: "Test moved to trash", test });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Restore a test from trash
export const restoreTestFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    test.trashed = false;
    await test.save();
    // Emit realtime event
    const io = req.app.get('io');
    if (io) io.emit('test:updated', test);
    res.json({ message: "Test restored", test });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Duplicate a test (clone name, description, project, persona)
export const duplicateTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    // Find original test
    const original = await Test.findById(req.params.id).populate('createdBy');
    if (!original) return res.status(404).json({ error: "Test not found" });

    // Ownership check (same as moveTestToTrash)
    const creator = original.createdBy as any;
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: "User not found" });
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // Determine new unique name
    const baseName = original.name.replace(/ \(\d+\)$/g, "");
    const regex = new RegExp(`^${baseName} \\((\\d+)\\)$`);
    const siblings = await Test.find({ name: { $regex: `^${baseName}` } });
    let max = 0;
    siblings.forEach(t => {
      const m = t.name.match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > max) max = num;
      }
    });
    const newName = `${baseName} (${max + 1})`;

    const duplicated = await Test.create({
      name: newName,
      description: original.description,
      project: original.project,
      personas: original.personas,
      createdBy: req.user._id,
    });

    // Emit realtime event
    const io = req.app.get('io');
    if (io) io.emit('test:created', duplicated);

    res.status(201).json(duplicated);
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
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    const io = req.app.get('io');
    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    if (deleteTestRuns) {
    // Delete all test runs and artifacts associated with this test
    const TestRun = (await import('../models/testrun.model')).default;
    const Artifact = (await import('../models/artifact.model')).default;
    const testRuns = await TestRun.find({ test: test._id });
    for (const testRun of testRuns) {
      await Artifact.deleteMany({ testRun: testRun._id });
      await testRun.deleteOne();
      if (io) {
        io.emit('testRun:deleted', { _id: testRun._id });
      }
    }
    }
    await test.deleteOne();
    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('test:deleted', { _id: req.params.id });
    }
    res.json({ message: "Test deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getTestAnalysisHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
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
    const analysisHistory = Array.isArray(test.analysis) ? test.analysis : [];
    res.json(analysisHistory);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get total tests count (analytics)
export const getTestsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // Count only regular tests accessible to the user
    const allTests = await Test.find().populate('createdBy');
    let testCount = 0;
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
        if (requestingUser._id.toString() === owningAdminId && test.trashed !== true) {
          testCount++;
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId && test.trashed !== true) {
          testCount++;
        }
      }
    }
    res.json({ count: testCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// --- Advanced search, filter, sort & paginate tests ---
export const searchTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }

    // 1. Load all accessible tests (re-use getTests logic but without cache)
    const allTests = await Test.find()
      .populate('createdBy')
      .populate('project', 'name')
      .populate('personas', 'name')
      .populate({ path: 'runs', select: 'status' });

    const accessible: any[] = [];
    for (const t of allTests) {
      const creator = t.createdBy as any;
      // Skip orphaned tests that have no creator (data inconsistency)
      if (!creator) {
        console.warn(`searchTests: skipping test ${t._id} without createdBy reference`);
        continue;
      }
      const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
      const requesterAdminId = (requestingUser.invitedBy || requestingUser._id).toString();
      if (owningAdminId === requesterAdminId) accessible.push(t);
    }

    // 2. Apply query-param filters
    const {
      q,
      project,
      persona,
      role,
      runStatus,
      createdFrom,
      createdTo,
      sort = 'updated',
      order = 'desc',
      page = '1',
      limit = '25',
    } = req.query as Record<string, string>;

    let filtered = accessible.filter(t => t.trashed !== true);

    if (q) {
      const regex = new RegExp(q, 'i');
      filtered = filtered.filter(t => {
        if (regex.test(t.name) || regex.test(t.description || '')) return true;
        // project name
        if (t.project && regex.test(((t.project as any)?.name || ''))) return true;
        // persona name
        if (t.personas && regex.test(((t.personas as any[])?.map(p => p.name) || []).join(' '))) return true;
        // creator name
        const creator = t.createdBy as any;
        if (creator) {
          const creatorName = `${creator.firstName ?? ''} ${creator.lastName ?? ''}`.trim();
          if (regex.test(creatorName)) return true;
        }
        return false;
      });
    }

    if (project) {
      const arr = project.split(',');
      filtered = filtered.filter(t => {
        if (!t.project) return false;
        // t.project can be populated object or ID string
        const projId = typeof t.project === 'string' ? t.project : (t.project as any)._id;
        return arr.includes(String(projId));
      });
    }
    if (persona) {
      const arr = persona.split(',');
      filtered = filtered.filter(t => {
        if (!t.personas) return false;
        const persIds = typeof t.personas === 'string' ? [t.personas] : (t.personas as any[]).map(p => typeof p === 'string' ? p : (p as any)._id);
        return persIds.some(persId => arr.includes(String(persId)));
      });
    }
    if (role) {
      filtered = filtered.filter(t => (t.createdBy as any).role === role);
    }
    if (runStatus) {
      const withStatus: typeof filtered = [];
      for (const t of filtered) {
        const succ = await TestRun.countDocuments({ test: t._id, status: 'succeeded' });
        const fail = await TestRun.countDocuments({ test: t._id, status: 'failed' });
        if (runStatus === 'never' && succ === 0 && fail === 0) {
          withStatus.push(t);
        } else if (runStatus === 'success' && succ > 0) {
          withStatus.push(t);
        } else if (runStatus === 'failed' && fail > 0) {
          withStatus.push(t);
        }
      }
      filtered = withStatus;
    }
    if (createdFrom || createdTo) {
      const from = createdFrom ? new Date(createdFrom) : new Date(0);
      const to = createdTo ? new Date(createdTo) : new Date();
      filtered = filtered.filter(t => t.createdAt >= from && t.createdAt <= to);
    }

    // 3. Sorting
    const dir = order === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      let av: any;
      let bv: any;
      switch (sort) {
        case 'name':
          av = a.name.toLowerCase();
          bv = b.name.toLowerCase();
          break;
        case 'project':
          av = ((a.project as any)?.name || '').toLowerCase();
          bv = ((b.project as any)?.name || '').toLowerCase();
          break;
        case 'succRuns':
          av = a.runs?.filter((r: any) => r.status === 'succeeded').length || 0;
          bv = b.runs?.filter((r: any) => r.status === 'succeeded').length || 0;
          break;
        case 'failRuns':
          av = a.runs?.filter((r: any) => r.status === 'failed').length || 0;
          bv = b.runs?.filter((r: any) => r.status === 'failed').length || 0;
          break;
        case 'created':
          av = a.createdAt;
          bv = b.createdAt;
          break;
        default: // updated
          av = a.updatedAt;
          bv = b.updatedAt;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });

    // 4. Pagination
    const pageNum = Math.max(1, parseInt(page, 10));
    const lim = Math.max(1, Math.min(100, parseInt(limit, 10)));
    const total = filtered.length;
    const paged = filtered.slice((pageNum - 1) * lim, pageNum * lim);

    // 5. Map to response schema with accurate run counts
    const resp = await Promise.all(paged.map(async (t) => {
      const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
        TestRun.countDocuments({ test: t._id, status: 'succeeded' }),
        TestRun.countDocuments({ test: t._id, status: 'failed' }),
        TestRun.countDocuments({ test: t._id }),
      ]);
      return {
        _id: t._id,
        name: t.name,
        description: t.description,
        project: t.project ? { _id: (t.project as any)._id, name: (t.project as any).name } : null,
        persona: (() => {
          if (Array.isArray(t.personas) && t.personas.length > 0) {
            const p:any = t.personas[0];
            return p ? { _id: p._id, name: p.name } : null;
          }
          if (t.persona) {
            return { _id: (t.persona as any)._id, name: (t.persona as any).name };
          }
          return null;
        })(),
        personas: (()=>{
          if (Array.isArray(t.personas)) {
            return (t.personas as any[]).map(p=>p && ({ _id: p._id, name: p.name })).filter(Boolean);
          }
          return [];
        })(),
        personaNames: (()=>{
          if (Array.isArray(t.personas)) {
            return (t.personas as any[]).map(p=>p && p.name).filter(Boolean);
          }
          return [];
        })(),
        createdBy: {
          name: `${(t.createdBy as any).firstName} ${(t.createdBy as any).lastName}`.trim(),
          role: (t.createdBy as any).role,
        },
        runsCount: successfulRuns + failedRuns,
        successfulRuns,
        failedRuns,
        totalRuns,
        updatedAt: t.updatedAt,
        createdAt: t.createdAt,
      };
    }));

    res.json({ total, page: pageNum, limit: lim, data: resp });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}

// Get all testruns for a test (non-trashed only)
export const getTestRunsForTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const { id } = req.params;
    // Check test exists and access
    const test = await Test.findById(id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    const creator = test.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    if (!requestingUser.invitedBy) {
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    // Find all non-trashed testruns for this test
    const testruns = await TestRun.find({ test: id, trashed: { $ne: true } })
      .populate({ path: 'persona', select: 'name' })
      .populate('artifacts');
    const result = testruns.map(tr => {
      const personaName = tr.persona && typeof tr.persona === 'object' && 'name' in tr.persona ? (tr.persona as any).name : undefined;
      const recordings = (tr.artifacts || []).filter((a: any) => a.type === 'recording');
      return {
        _id: tr._id,
        personaName,
        status: tr.status,
        browserUseStatus: tr.browserUseStatus,
        stepsWithScreenshots: tr.stepsWithScreenshots,
        recordings,
        analysis: tr.analysis,
        test: id,
        scheduledFor: tr.scheduledFor,
      };
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all trashed tests
export const getTrashedTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch only tests that ARE trashed
    const trashedTests = await Test.find({ trashed: true })
      .populate('createdBy')
      .populate('project', 'name')
      .populate('personas', 'name');

    const accessible = trashedTests.filter(testDoc => {
      const creator = testDoc.createdBy as any;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return (!requestingUser.invitedBy && requestingUser._id.toString() === owningAdminId) ||
             (requestingUser.invitedBy && requestingUser.invitedBy.toString() === owningAdminId);
    });

    // Build response with run counts
    const detailedTests = await Promise.all(accessible.map(async (testDoc: any) => {
      const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
        TestRun.countDocuments({ test: testDoc._id, status: 'succeeded' }),
        TestRun.countDocuments({ test: testDoc._id, status: 'failed' }),
        TestRun.countDocuments({ test: testDoc._id }),
      ]);

      return {
        _id: testDoc._id,
        name: testDoc.name,
        description: testDoc.description,
        project: testDoc.project ? { _id: (testDoc.project as any)._id, name: (testDoc.project as any).name } : null,
        persona: (() => {
          if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
            const p:any = testDoc.personas[0];
            return p ? { _id: p._id, name: p.name } : null;
          }
          if (testDoc.persona) {
            return { _id: (testDoc.persona as any)._id, name: (testDoc.persona as any).name };
          }
          return null;
        })(),
        personas: (()=>{
          if (Array.isArray(testDoc.personas)) {
            return (testDoc.personas as any[]).map(p=>p && ({ _id: p._id, name: p.name })).filter(Boolean);
          }
          return [];
        })(),
        personaNames: (()=>{
          if (Array.isArray(testDoc.personas)) {
            return (testDoc.personas as any[]).map(p=>p && p.name).filter(Boolean);
          }
          return [];
        })(),
        successfulRuns,
        failedRuns,
        totalRuns,
        trashed: true,
      };
    }));

    res.json(detailedTests);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Empty trash - permanently delete all trashed tests for the user's admin group
export const emptyTestTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch only tests that ARE trashed and belong to this admin group
    const trashedTests = await Test.find({ trashed: true }).populate('createdBy');

    const accessible = trashedTests.filter(testDoc => {
      const creator = testDoc.createdBy as any;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return (!requestingUser.invitedBy && requestingUser._id.toString() === owningAdminId) ||
             (requestingUser.invitedBy && requestingUser.invitedBy.toString() === owningAdminId);
    });

    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    let deletedCount = 0;
    const io = req.app.get('io');

    for (const test of accessible) {
      if (deleteTestRuns) {
        // Delete all test runs and artifacts associated with this test
        const TestRun = (await import('../models/testrun.model')).default;
        const Artifact = (await import('../models/artifact.model')).default;
        const testRuns = await TestRun.find({ test: test._id });
        for (const testRun of testRuns) {
          await Artifact.deleteMany({ testRun: testRun._id });
          await testRun.deleteOne();
          if (io) {
            io.emit('testRun:deleted', { _id: testRun._id });
          }
        }
      }
      await test.deleteOne();
      deletedCount++;
      if (io) {
        io.emit('test:deleted', { _id: test._id });
      }
    }

    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('test:trashEmptied', { deletedCount });
    }

    res.json({ message: `${deletedCount} tests permanently deleted from trash`, deletedCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};


