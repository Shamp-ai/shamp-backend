import { Request, Response } from 'express';
import BatchTest from '../models/batchTest.model';
import Project from '../models/project.model';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';
import { analyzeBatchTestOutputs as analyzeBatchTestOutputsService } from '../services/analysis.service';
import NodeCache from 'node-cache';

const cache = new NodeCache({ stdTTL: 600 }); // 10 minutes TTL

export const createBatchTest = async (req: Request, res: Response) => {
  try {
    const { project, batchPersona, test } = req.body;
    if (!project || !batchPersona || !test) {
      return res.status(400).json({ error: 'project, batchPersona, and test are required.' });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    // Fetch project and batchPersona
    const projectDoc = await Project.findById(project).populate('createdBy');
    if (!projectDoc) {
      return res.status(404).json({ error: 'Project not found' });
    }
    const batchPersonaDoc = await BatchPersona.findById(batchPersona);
    if (!batchPersonaDoc) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    // Access control: only admin group can create
    const creator = projectDoc.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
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
    // Invalidate cache for this admin group
    cache.del(`batchTests:${owningAdminId}`);
    const batchTest = await BatchTest.create({
      project,
      batchPersona,
      test,
      testRuns: [],
      createdBy: req.user._id,
    });
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchTest:created', batchTest);
    }
    res.status(201).json(batchTest);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getAllBatchTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    // Find all projects user has access to (admin group logic)
    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    // Find all projects where user is admin or invited member
    let adminId = user.invitedBy ? user.invitedBy.toString() : user._id.toString();
    const cacheKey = `batchTests:${adminId}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    // Find all projects owned by this admin
    const projects = await Project.find({
      $or: [
        { createdBy: adminId },
      ],
    });
    const projectIds = projects.map(p => p._id);
    // Find all non-trashed batch tests for these projects
    const batchTests = await BatchTest.find({ project: { $in: projectIds }, trashed: { $ne: true } })
      .populate('project')
      .populate('batchPersona')
      .populate('testRuns');
    cache.set(cacheKey, batchTests);
    res.json(batchTests);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getBatchTestById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const cacheKey = `batchTest:${adminId}:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    const batchTest = await BatchTest.findById(id)
      .populate('project')
      .populate('batchPersona')
      .populate('testRuns');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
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
    cache.set(cacheKey, batchTest);
    res.json(batchTest);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const updateBatchTest = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { batchPersona, test } = req.body;
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const batchTest = await BatchTest.findById(id).populate('project');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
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
    if (batchPersona !== undefined) batchTest.batchPersona = batchPersona;
    if (test !== undefined) batchTest.test = test;
    await batchTest.save();
    await batchTest.populate('project');
    await batchTest.populate('batchPersona');
    await batchTest.populate('testRuns');
    // Invalidate cache for this admin group and this batch test
    cache.del(`batchTests:${owningAdminId}`);
    cache.del(`batchTest:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysis:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysisHistory:${owningAdminId}:${id}`);
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchTest:updated', batchTest);
    }
    res.json(batchTest);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const moveBatchTestToTrash = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const batchTest = await BatchTest.findById(id).populate('project');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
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
    batchTest.trashed = true;
    await batchTest.save();
    // Invalidate cache for this admin group and this batch test
    cache.del(`batchTests:${owningAdminId}`);
    cache.del(`batchTest:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysis:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysisHistory:${owningAdminId}:${id}`);
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchTest:trashed', batchTest);
    }
    res.json({ message: 'BatchTest moved to trash', batchTest });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const deleteBatchTest = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const batchTest = await BatchTest.findById(id).populate('project');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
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
    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    if (deleteTestRuns) {
      // Delete all test runs and artifacts associated with this batch test
      const TestRun = (await import('../models/testrun.model')).default;
      const Artifact = (await import('../models/artifact.model')).default;
      const testRuns = await TestRun.find({ _id: { $in: batchTest.testRuns } });
      for (const testRun of testRuns) {
        await Artifact.deleteMany({ testRun: testRun._id });
        await testRun.deleteOne();
      }
    }
    await batchTest.deleteOne();
    // Invalidate cache for this admin group and this batch test
    cache.del(`batchTests:${owningAdminId}`);
    cache.del(`batchTest:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysis:${owningAdminId}:${id}`);
    cache.del(`batchTestAnalysisHistory:${owningAdminId}:${id}`);
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchTest:deleted', { _id: id });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const analyzeBatchTestOutputs = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const cacheKey = `batchTestAnalysis:${adminId}:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    const batchTest = await BatchTest.findById(id).populate('project');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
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
    const latestAnalysis = await analyzeBatchTestOutputsService(id);
    cache.set(cacheKey, latestAnalysis);
    res.json(latestAnalysis);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getBatchTestAnalysisHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const { id } = req.params;
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const cacheKey = `batchTestAnalysisHistory:${adminId}:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    const batchTest = await BatchTest.findById(id).populate('project');
    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control: only admin group
    const project = batchTest.project as any;
    const creator = project.createdBy as any;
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
    const analysisHistory = Array.isArray(batchTest.analysis) ? batchTest.analysis : [];
    cache.set(cacheKey, analysisHistory);
    res.json(analysisHistory);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 