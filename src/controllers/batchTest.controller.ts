import { Request, Response } from 'express';
import BatchTest from '../models/batchTest.model';
import Project from '../models/project.model';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';
import TestRun from '../models/testrun.model';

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
    // Find all projects owned by this admin
    const projects = await Project.find({
      $or: [
        { createdBy: adminId },
      ],
    });
    const projectIds = projects.map(p => p._id);
    // Find all non-trashed batch tests for these projects
    const batchTests = await BatchTest.find({ project: { $in: projectIds }, trashed: { $ne: true } })
      .sort({ updatedAt: -1, createdAt: -1 })
      .populate('project')
      .populate('test')
      .populate('batchPersona')
      .populate({ 
        path: 'testRuns', 
        select: 'status',
        match: { trashed: { $ne: true } } // Only populate non-trashed test runs
      });

    const formatted = batchTests.map(bt => {
      // Filter out any null entries from the populate match filter
      const runArray = Array.isArray(bt.testRuns) ? (bt.testRuns as any[]).filter(r => r !== null) : [];
      const successfulRuns = runArray.filter(r => r.status === 'succeeded' || r.status === 'success').length;
      const failedRuns = runArray.filter(r => r.status === 'failed' || r.status === 'error').length;

      return {
        _id: bt._id,
        project: {
          _id: (bt.project as any)?._id,
          name: (bt.project as any)?.name,
        },
        test: {
          _id: (bt.test as any)?._id,
          name: (bt.test as any)?.name,
          description: (bt.test as any)?.description,
        },
        batchPersona: bt.batchPersona && typeof bt.batchPersona === 'object'
          ? { _id: (bt.batchPersona as any)._id, name: (bt.batchPersona as any).name }
          : bt.batchPersona,
        testrunsCount: runArray.length,
        successfulRuns,
        failedRuns,
        status: bt.status,
      };
    });

    res.json(formatted);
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
    const batchTest = await BatchTest.findById(id)
      .populate('project')
      .populate('test')
      .populate('batchPersona')
      .populate({
        path: 'testRuns',
        populate: { path: 'persona artifacts' },
        match: { trashed: { $ne: true } } // Only populate non-trashed test runs
      });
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
    // Filter out any null entries from the populate match filter and return only testrun ids
    const runsArray = Array.isArray(batchTest.testRuns) ? (batchTest.testRuns as any[]).filter(r => r !== null) : [];
    const runIds = runsArray.map(tr => tr._id);
    const successfulRuns = runsArray.filter(r=>r.status === 'succeeded' || r.status==='success' || r.status==='succeeded').length;
    const failedRuns = runsArray.filter(r=>r.status === 'failed' || r.status==='error' || r.status==='failed').length;

    const analysisSorted = Array.isArray(batchTest.analysis)
      ? [...batchTest.analysis].sort((a: any, b: any) => {
          const d1 = new Date(a.createdAt).getTime();
          const d2 = new Date(b.createdAt).getTime();
          return d2 - d1;
        })
      : batchTest.analysis;

    res.json({
      _id: batchTest._id,
      project: {
        _id: (batchTest.project as any)?._id,
        name: (batchTest.project as any)?.name,
      },
      test: {
        _id: (batchTest.test as any)?._id,
        name: (batchTest.test as any)?.name,
        description: (batchTest.test as any)?.description,
      },
      testruns: runIds,
      successfulRuns,
      failedRuns,
      analysis: analysisSorted,
      status: batchTest.status,
      batchPersona: batchTest.batchPersona && typeof batchTest.batchPersona === 'object'
        ? { _id: (batchTest.batchPersona as any)._id,
            name: (batchTest.batchPersona as any).name }
        : String(batchTest.batchPersona),
    });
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

export const restoreBatchTestFromTrash = async (req: Request, res: Response) => {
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
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: 'User not found' });
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    batchTest.trashed = false;
    await batchTest.save();
    // Emit real-time update
    const io = req.app.get('io');
    if (io) io.emit('batchTest:updated', batchTest);
    res.json({ message: 'BatchTest restored', batchTest });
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
    res.json(analysisHistory);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Duplicate a batch test (clone project, batchPersona, test)
export const duplicateBatchTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    // Find original batch test
    const original = await BatchTest.findById(req.params.id).populate('project');
    if (!original) return res.status(404).json({ error: 'BatchTest not found' });
    // Access control (same as move to trash)
    const project = original.project as any;
    const creator = project.createdBy as any;
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: 'User not found' });
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Create duplicate (no testRuns yet)
    const duplicated = await BatchTest.create({
      project: original.project,
      batchPersona: original.batchPersona,
      test: original.test,
      testRuns: [],
      createdBy: req.user._id,
    });
    // Emit realtime event
    const io = req.app.get('io');
    if (io) io.emit('batchTest:created', duplicated);
    res.status(201).json(duplicated);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all test runs for a given Batch Test (non-trashed only)
export const getTestRunsForBatchTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const { id } = req.params;

    // Fetch batch test and ensure it exists
    const batchTest = await BatchTest.findById(id)
      .populate({ path: 'project', select: 'createdBy' })
      .populate({ path: 'testRuns', populate: [
        { path: 'persona', select: 'name' },
        { path: 'artifacts' },
      ] });

    if (!batchTest) return res.status(404).json({ error: 'BatchTest not found' });

    // Access-control: same admin-group logic as other handlers
    const project: any = batchTest.project;
    if (!project || !project.createdBy) {
      return res.status(500).json({ error: 'BatchTest.project not populated correctly' });
    }

    const creator = project.createdBy as any;
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: 'User not found' });
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Fetch runs in one lightweight query instead of relying on populated docs
    const runDocs = await TestRun.find({ _id: { $in: batchTest.testRuns }, trashed: { $ne: true } })
      .select('_id status browserUseStatus scheduledFor persona analysis')
      .populate({ path: 'persona', select: 'name' })
      .lean();

    const result = runDocs.map((tr: any) => ({
        _id: tr._id,
      personaName: tr.persona && typeof tr.persona === 'object' ? tr.persona.name : undefined,
        status: tr.status,
        browserUseStatus: tr.browserUseStatus,
        analysis: tr.analysis,
      scheduledFor: tr.scheduledFor,
        test: String(batchTest.test),
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all trashed batch tests (mirrors getAllBatchTests but filters trashed=true)
export const getTrashedBatchTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    const adminId = user.invitedBy ? user.invitedBy.toString() : user._id.toString();

    // All projects owned by this admin
    const projects = await Project.find({ createdBy: adminId });
    const projectIds = projects.map(p => p._id);

    // Trashed batch tests only
    const batchTests = await BatchTest.find({ project: { $in: projectIds }, trashed: true })
      .sort({ updatedAt: -1, createdAt: -1 })
      .populate('project')
      .populate('test')
      .populate('batchPersona')
      .populate({ path: 'testRuns', select: 'status' });

    const formatted = batchTests.map(bt => {
      const runArray = Array.isArray(bt.testRuns) ? (bt.testRuns as any[]) : [];
      const successfulRuns = runArray.filter(r => r.status === 'succeeded' || r.status === 'success').length;
      const failedRuns = runArray.filter(r => r.status === 'failed' || r.status === 'error').length;

      return {
        _id: bt._id,
        project: {
          _id: (bt.project as any)?._id,
          name: (bt.project as any)?.name,
        },
        test: {
          _id: (bt.test as any)?._id,
          name: (bt.test as any)?.name,
          description: (bt.test as any)?.description,
        },
        batchPersona: bt.batchPersona && typeof bt.batchPersona === 'object'
          ? { _id: (bt.batchPersona as any)._id, name: (bt.batchPersona as any).name }
          : bt.batchPersona,
        testrunsCount: runArray.length,
        successfulRuns,
        failedRuns,
        trashed: true,
      };
    });

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Empty trash - permanently delete all trashed batch tests for the user's admin group
export const emptyBatchTestTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    const adminId = user.invitedBy ? user.invitedBy.toString() : user._id.toString();

    // All projects owned by this admin
    const projects = await Project.find({ createdBy: adminId });
    const projectIds = projects.map(p => p._id);

    // Find all trashed batch tests for these projects
    const trashedBatchTests = await BatchTest.find({ project: { $in: projectIds }, trashed: true });

    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    let deletedCount = 0;

    for (const batchTest of trashedBatchTests) {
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
      deletedCount++;
    }

    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchTest:trashEmptied', { deletedCount });
    }

    res.json({ message: `${deletedCount} batch tests permanently deleted from trash`, deletedCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 