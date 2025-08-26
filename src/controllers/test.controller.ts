import { Request, Response } from "express";
import Test from "../models/test.model";
import Project from "../models/project.model";
import Persona from "../models/persona.model";
import TestRun from '../models/testrun.model';
import { generateEmbedding } from '../services/embedding.service';
import { 
  getUserWorkspaceRole
} from "../utils/permissions";
import { checkPermission, trackUsage } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';
import { CloudinaryService } from '../services/cloudinary.service';
import { deleteVoice } from '../services/elevenlabs.service';
import { capitalizeName } from '../utils/validation';

// Create a new test
export const createTest = async (req: Request, res: Response) => {
  try {
    let { name, description, descriptionBlocks, project, persona, browserViewportWidth, browserViewportHeight, files } = req.body as any;
    if (!name || !description || !project || !persona) {
      return res.status(400).json({ error: "Test name, description, project, and persona are required." });
    }
    name = capitalizeName(name);
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (!req.workspaceId) {
      return res.status(400).json({ error: "Workspace context missing" });
    }

    // ----- Billing: ensure workspace can create a test -----
    try {
      const perm = await checkPermission(req.workspaceId, { featureId: 'tests' });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Test creation limit reached', code: perm.code, balance: perm.balance });
      }
    } catch (permErr: any) {
      console.error('Billing checkPermission error (create test):', permErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }

    // ----- Billing: ensure workspace is allowed to specify custom device/viewport -----
    // try {
    //   const permDevice = await checkPermission(req.workspaceId, {
    //     featureId: 'device_types', // boolean feature – no balance deduction
    //   });
    //   if (!permDevice.allowed) {
    //     return res.status(402).json({ error: 'Custom device type not available on current plan', code: permDevice.code });
    //   }
    // } catch (permErr: any) {
    //   console.error('Billing checkPermission error (device types):', permErr);
    //   return res.status(500).json({ error: 'Billing check failed' });
    // }
    
    // Check that project exists and belongs to the current workspace
    const projectDoc = await Project.findById(project);
    if (!projectDoc) {
      return res.status(404).json({ error: "Project not found" });
    }
    if (projectDoc.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: "Project does not belong to current workspace" });
    }
    
    // Check that persona exists
    const personaDoc = await Persona.findById(persona);
    if (!personaDoc) {
      return res.status(404).json({ error: "Persona not found" });
    }
    // Enforce one-project-per-persona: if persona already used in another project's test, block
    try {
      const existing = await Test.findOne({ workspace: req.workspaceId, personas: persona });
      if (existing && String(existing.project) !== String(project)) {
        return res.status(409).json({ error: 'This persona is already used in a different project. Select another persona.' });
      }
    } catch {}
    
    // Fetch workspace default maxAgentSteps
    let maxAgentSteps = 50;
    try {
      const Workspace = (await import('../models/workspace.model')).default;
      const workspace = await Workspace.findById(req.workspaceId);
      if (workspace && workspace.maxAgentStepsDefault) {
        maxAgentSteps = workspace.maxAgentStepsDefault;
      }
    } catch {}

    // Build text used for embedding
    const embeddingTextParts = [name, description];
    if (projectDoc && projectDoc.name) embeddingTextParts.push(projectDoc.name);
    const embeddingVector = await generateEmbedding(embeddingTextParts.filter(Boolean).join('\n'));

    // Handle file uploads
    let fileMetas: any[] = [];
    const allowedTypes = [
      'text/plain','text/csv','application/json','application/xml','text/xml','text/html','text/markdown',
      'image/jpeg','image/png','image/gif','image/webp',
      'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'
    ];
    if (Array.isArray(files) && files.length) {
      const { getFileUploadPresignedUrl } = await import('../services/browseruse.service');
      for (const f of files) {
        const { fileName, contentType, data } = f || {};
        if (!fileName || !contentType || !data) continue;
        if (!allowedTypes.includes(contentType)) continue;
        try {
          const uploadedName = await getFileUploadPresignedUrl({ fileName, contentType, data: Buffer.from(data, 'base64') });
          if (uploadedName) {
            fileMetas.push({ fileName: uploadedName, contentType, uploadedAt: new Date() });
          }
        } catch(err) {
          console.error('File upload failed:', err);
        }
      }
    }

    const test = await Test.create({
      name,
      description,
      ...(descriptionBlocks ? { descriptionBlocks } : {}),
      project,
      workspace: req.workspaceId,
      personas: [persona],
      createdBy: req.user._id,
      browserViewportWidth,
      browserViewportHeight,
      maxAgentSteps,
      embedding: embeddingVector,
      ...(fileMetas.length ? { files: fileMetas } : {}),
    });
    // Best-effort: update persona's Agent Profile allowed domains from project host
    try {
      const agentProfileId = (personaDoc as any).agentProfileId as string | undefined;
      if (agentProfileId && projectDoc?.url) {
        const host = new URL(projectDoc.url).hostname;
        if (host) {
          const { updateAgentProfile } = await import('../services/browseruse.service');
          const oauthDomains = ['accounts.google.com','www.facebook.com','github.com','login.microsoftonline.com'];
          const allowedDomains = [host, ...oauthDomains];
          await updateAgentProfile(agentProfileId, { allowed_domains: allowedDomains });
        }
      }
    } catch {}
    
    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('test:created', { ...test.toObject(), workspace: req.workspaceId });
    }
    res.status(201).json(test);

    // Billing: deduct 1 test slot
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'tests',
        value: 1,
        idempotencyKey: `test_${test._id}`,
      });
    } catch (usageErr) {
      console.error('Autumn trackUsage error (create test):', usageErr);
    }
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create test');
  }
};

// Partially update a test (admin and members: any)
export const updateTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only update tests they created themselves
    if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    const { name, description, descriptionBlocks, project, persona, browserViewportWidth, browserViewportHeight, files } = req.body as any;

    // Allow partial updates: only update fields that are present
    if (name !== undefined) test.name = capitalizeName(name);
    if (description !== undefined) test.description = description;
    if (descriptionBlocks !== undefined) (test as any).descriptionBlocks = descriptionBlocks;
    if (project !== undefined) {
      // Validate that the new project belongs to the same workspace
      const projectDoc = await Project.findById(project);
      if (!projectDoc) {
        return res.status(404).json({ error: "Project not found" });
      }
      if (projectDoc.workspace?.toString() !== req.workspaceId) {
        return res.status(403).json({ error: "Project does not belong to current workspace" });
      }
      // Enforce one-project-per-persona if persona already set on test
      try {
        const currentPersona = Array.isArray(test.personas) && test.personas[0] ? String(test.personas[0]) : null;
        if (currentPersona) {
          const other = await Test.findOne({ workspace: req.workspaceId, personas: currentPersona });
          if (other && String(other.project) !== String(project)) {
            return res.status(409).json({ error: 'This persona is already used in a different project. Select another persona.' });
          }
        }
      } catch {}
      test.project = project;
    }
    if (persona !== undefined) {
      // If personas array does not exist, initialize it
      if (!Array.isArray(test.personas)) test.personas = [];
      // Remove if already present (to avoid duplicates)
      test.personas = test.personas.filter((p: any) => String(p) !== String(persona));
      // Enforce one-project-per-persona against existing tests of this persona
      try {
        const existing = await Test.findOne({ workspace: req.workspaceId, personas: persona });
        if (existing && String(existing.project) !== String(test.project ?? req.body.project)) {
          return res.status(409).json({ error: 'This persona is already used in a different project. Select another persona.' });
        }
      } catch {}
      // Unshift new persona to the front
      test.personas.unshift(persona);
    }
    if (browserViewportWidth !== undefined) test.browserViewportWidth = browserViewportWidth;
    if (browserViewportHeight !== undefined) test.browserViewportHeight = browserViewportHeight;

    /* ---------------- File uploads ---------------- */
    if (Array.isArray(files)) {
      const allowedTypes = [
        'text/plain','text/csv','application/json','application/xml','text/xml','text/html','text/markdown',
        'image/jpeg','image/png','image/gif','image/webp',
        'application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'
      ];
      const metas: any[] = [];
      const { getFileUploadPresignedUrl } = await import('../services/browseruse.service');
      for (const f of files) {
        const { fileName, contentType, data } = f || {};
        // Keep existing metadata pass-through (when editing, client may send fileName+contentType only)
        if (fileName && contentType && !data) {
          metas.push({ fileName, contentType, uploadedAt: new Date() });
          continue;
        }
        if (!fileName || !contentType || !data) continue;
        if (!allowedTypes.includes(contentType)) continue;
        try {
          const uploadedName = await getFileUploadPresignedUrl({ fileName, contentType, data: Buffer.from(data, 'base64') });
          if (uploadedName) {
            metas.push({ fileName: uploadedName, contentType, uploadedAt: new Date() });
          }
        } catch(err){ console.error('File upload failed:', err); }
      }
      test.files = metas;
    }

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

    // Best-effort: update persona Agent Profile allowed domains after potential project/persona change
    try {
      const personaId = Array.isArray(test.personas) && test.personas[0] ? String(test.personas[0]) : null;
      if (personaId) {
        const pDoc = await Persona.findById(personaId);
        const agentProfileId = (pDoc as any)?.agentProfileId as string | undefined;
        const projDoc = await Project.findById(test.project);
        if (agentProfileId && projDoc?.url) {
          const host = new URL(projDoc.url).hostname;
          if (host) {
            const { updateAgentProfile } = await import('../services/browseruse.service');
            const oauthDomains = ['accounts.google.com','www.facebook.com','github.com','login.microsoftonline.com'];
            const allowedDomains = [host, ...oauthDomains];
            await updateAgentProfile(agentProfileId, { allowed_domains: allowedDomains });
          }
        }
      }
    } catch {}

    // Populate project and personas so the response contains names for immediate UI use
    await test.populate('project', 'name');
    await test.populate('personas', 'name');

    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('test:updated', { ...test.toObject(), workspace: req.workspaceId });
    }
    res.json(test);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update test');
  }
};

// Get all tests (admin and members: all)
export const getTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can see all tests created in the workspace
    const tests = await Test.find({ 
      workspace: req.workspaceId,
      trashed: { $ne: true }
    }).populate('createdBy');
    
    // Populate necessary fields
    await Test.populate(tests, [
      { path: 'project', select: 'name' },
      { path: 'personas', select: 'name' },
      { path: 'runs', select: 'status' }
    ]);
    
    // Build detailed response objects for each accessible test
    const detailedTests = await Promise.all(tests.map(async (testDoc: any) => {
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
        descriptionBlocks: (testDoc as any).descriptionBlocks ?? undefined,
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
    handleUnexpectedError(res, err, 'Failed to get tests');
  }
};

// Get a single test by ID (admin and members: any)
export const getTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id)
      .populate('createdBy')
      .populate('project', 'name')
      .populate('personas', 'name');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view any test in the workspace
    
    // Compute run counts
    const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
      TestRun.countDocuments({ test: req.params.id, status: 'succeeded' }),
      TestRun.countDocuments({ test: req.params.id, status: 'failed' }),
      TestRun.countDocuments({ test: req.params.id }),
    ]);

    const creator = test.createdBy as any;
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
      descriptionBlocks: (test as any).descriptionBlocks ?? undefined,
      project: test.project ? { _id: (test.project as any)._id, name: (test.project as any).name } : null,
      personaNames,
      personas: personasArr,
      successfulRuns,
      failedRuns,
      totalRuns,
      analysis: test.analysis?.sort((a,b)=> new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      browserViewportWidth: test.browserViewportWidth,
      browserViewportHeight: test.browserViewportHeight,
      files: Array.isArray(test.files) ? test.files.map(f=> ({ fileName: f.fileName, contentType: f.contentType, uploadedAt: f.uploadedAt })) : [],
      createdBy: creatorSafe,
      createdAt: test.createdAt,
      updatedAt: test.updatedAt,
    };

    res.json(response);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test');
  }
};

// Move a test to trash (soft delete)
export const moveTestToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only trash tests they created themselves
    if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    test.trashed = true;
    await test.save();
    
    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('test:trashed', { _id: test._id, test: test.toObject(), workspace: req.workspaceId });
    }
    res.json({ message: "Test moved to trash", test });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to move test to trash');
  }
};

// Restore a test from trash
export const restoreTestFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only restore tests they created themselves
    if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    test.trashed = false;
    await test.save();
    
    // Emit realtime event with workspace context
    const io = req.app.get('io');
    if (io) io.emit('test:restored', { _id: test._id, test: test.toObject(), workspace: req.workspaceId });
    res.json({ message: "Test restored", test });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to restore test from trash');
  }
};

// Duplicate a test (clone name, description, project, persona)
export const duplicateTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Find original test
    const original = await Test.findById(req.params.id).populate('createdBy');
    if (!original) return res.status(404).json({ error: "Test not found" });

    // Check if test belongs to the current workspace
    if (original.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }

    // Determine new unique name from workspace tests
    const workspaceTests = await Test.find({ workspace: req.workspaceId });
    const baseName = original.name.replace(/ \(\d+\)$/g, "");
    const regex = new RegExp(`^${baseName} \\((\\d+)\\)$`);
    let max = 0;
    workspaceTests.forEach(t => {
      const m = t.name.match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > max) max = num;
      }
    });
    const newName = `${baseName} (${max + 1})`;

    // ----- Billing: ensure workspace can create an additional test -----
    try {
      const perm = await checkPermission(req.workspaceId, { featureId: 'tests' });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Test creation limit reached', code: perm.code, balance: perm.balance });
      }
    } catch (permErr: any) {
      console.error('Billing checkPermission error (duplicate test):', permErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }

    const duplicated = await Test.create({
      name: newName,
      description: original.description,
      project: original.project,
      workspace: req.workspaceId,
      personas: original.personas,
      createdBy: req.user._id,
      browserViewportWidth: (original as any).browserViewportWidth,
      browserViewportHeight: (original as any).browserViewportHeight,
      maxAgentSteps: (original as any).maxAgentSteps,
    });

    // Emit realtime event with workspace context
    const io = req.app.get('io');
    if (io) io.emit('test:created', { ...duplicated.toObject(), workspace: req.workspaceId });

    res.status(201).json(duplicated);

    // Billing: deduct 1 test slot
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'tests',
        value: 1,
        idempotencyKey: `test_${duplicated._id}`,
      });
    } catch (usageErr) {
      console.error('Autumn trackUsage error (duplicate test):', usageErr);
    }
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to duplicate test');
  }
};

// Update deleteTest to support an optional ?deleteTestRuns=true query parameter. If true, delete all test runs and their artifacts as before. If false or absent, only delete the test document itself.
export const deleteTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only delete tests they created themselves
    if (userRole === 'member' && test.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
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

      // Delete cached TTS audio for this test run
      try {
        const TTSAudio = (await import('../models/ttsAudio.model')).default;
        const audios = await TTSAudio.find({ testRun: testRun._id });
        for (const audio of audios) {
          try {
            const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
            if (m && m[1]) {
              await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
            }

            try {
              const personaDoc = await Persona.findById(audio.persona);
              if (personaDoc?.elevenLabsVoiceId) {
                await deleteVoice(personaDoc.elevenLabsVoiceId);
              }
            } catch (e) {
              console.warn('Failed to delete ElevenLabs voice for persona', audio.persona?.toString());
            }
          } catch (err) {
            console.error('Failed to delete Cloudinary TTS audio:', err);
          }
        }
        await TTSAudio.deleteMany({ testRun: testRun._id });
      } catch (audioErr) {
        console.error('Failed to clean up TTS audio:', audioErr);
      }

      await testRun.deleteOne();
      if (io) {
        io.emit('testRun:deleted', { _id: testRun._id, workspace: req.workspaceId });
      }
    }
    }
    await test.deleteOne();
    // Emit Socket.IO event for real-time updates with workspace context
    if (io) {
      io.emit('test:deleted', { _id: req.params.id, workspace: req.workspaceId });
    }

    // Billing: refund 1 test slot
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'tests',
        value: -1,
        idempotencyKey: `deltest_${test._id}`,
      });
    } catch (refundErr) {
      console.error('Autumn trackUsage error (delete test):', refundErr);
    }

    res.json({ message: "Test deleted" });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete test');
  }
};

export const getTestAnalysisHistory = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const test = await Test.findById(req.params.id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view analysis history for any test in the workspace
    
    const analysisHistory = Array.isArray(test.analysis) ? test.analysis : [];
    res.json(analysisHistory);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test analysis history');
  }
};

// Get total tests count (analytics)
export const getTestsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can see count of all tests in the workspace
    const count = await Test.countDocuments({ 
      workspace: req.workspaceId,
      trashed: { $ne: true }
    });
    
    res.json({ count });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get tests count');
  }
};

// --- Advanced search, filter, sort & paginate tests ---
export const searchTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }

    // 1. Get all tests for this workspace
    const workspaceTests = await Test.find({ 
      workspace: req.workspaceId 
    }).populate([
      { path: 'createdBy' },
      { path: 'project', select: 'name' },
      { path: 'personas', select: 'name' },
      { path: 'runs', select: 'status' }
    ]);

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

    let filtered = workspaceTests.filter(t => t.trashed !== true);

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
        descriptionBlocks: (t as any).descriptionBlocks ?? undefined,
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
    handleUnexpectedError(res, err, 'Failed to search tests');
  }
}

// Get all testruns for a test (non-trashed only)
export const getTestRunsForTest = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    // Check test exists and access
    const test = await Test.findById(id).populate('createdBy');
    if (!test) return res.status(404).json({ error: "Test not found" });
    
    // Check if test belongs to the current workspace
    if (test.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view test runs for any test in the workspace
    // Find all non-trashed testruns for this test
    const testruns = await TestRun.find({ test: id, trashed: { $ne: true } })
      .populate({ path: 'persona', select: 'name avatarUrl' })
      .populate('artifacts');
    const result = testruns.map(tr => {
      const personaName = tr.persona && typeof tr.persona === 'object' && 'name' in tr.persona ? (tr.persona as any).name : undefined;
      const personaAvatarUrl = tr.persona && typeof tr.persona === 'object' && 'avatarUrl' in tr.persona ? (tr.persona as any).avatarUrl : undefined;
      const recordings = (tr.artifacts || []).filter((a: any) => a.type === 'recording');
      return {
        _id: tr._id,
        personaName,
        personaAvatarUrl,
        status: tr.status,
        browserUseStatus: tr.browserUseStatus,
        stepsWithScreenshots: tr.stepsWithScreenshots,
        recordings,
        analysis: tr.analysis,
        testName: test.name,
        test: id,
        scheduledFor: tr.scheduledFor,
      };
    });
    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get test runs for test');
  }
};

// Get all trashed tests
export const getTrashedTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }

    // Both admins and members can see all trashed tests created in the workspace
    const trashedTests = await Test.find({ 
      workspace: req.workspaceId,
      trashed: true 
    });
    
    // Populate necessary fields
    await Test.populate(trashedTests, [
      { path: 'createdBy' },
      { path: 'project', select: 'name' },
      { path: 'personas', select: 'name' }
    ]);

    // Build response with run counts
    const detailedTests = await Promise.all(trashedTests.map(async (testDoc: any) => {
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
    handleUnexpectedError(res, err, 'Failed to get trashed tests');
  }
};

// Empty trash - permanently delete all trashed tests for the user's workspace
export const emptyTestTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    let trashedTests;
    
    if (userRole === 'admin') {
      // Admins can delete all trashed tests in their workspace
      trashedTests = await Test.find({ 
        workspace: req.workspaceId,
        trashed: true 
      });
    } else {
      // Members can only delete trashed tests they created themselves in this workspace
      trashedTests = await Test.find({ 
        createdBy: req.user._id,
        workspace: req.workspaceId,
        trashed: true 
      });
    }

    const deleteTestRuns = req.query.deleteTestRuns === 'true';
    let deletedCount = 0;
    const io = req.app.get('io');

    for (const test of trashedTests) {
      if (deleteTestRuns) {
        // Delete all test runs and artifacts associated with this test
        const TestRun = (await import('../models/testrun.model')).default;
        const Artifact = (await import('../models/artifact.model')).default;
        const testRuns = await TestRun.find({ test: test._id });
        for (const testRun of testRuns) {
          await Artifact.deleteMany({ testRun: testRun._id });

          // Delete cached TTS audio for this test run
          try {
            const TTSAudio = (await import('../models/ttsAudio.model')).default;
            const audios = await TTSAudio.find({ testRun: testRun._id });
            for (const audio of audios) {
              try {
                const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                if (m && m[1]) {
                  await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                }

                try {
                  const personaDoc = await Persona.findById(audio.persona);
                  if (personaDoc?.elevenLabsVoiceId) {
                    await deleteVoice(personaDoc.elevenLabsVoiceId);
                  }
                } catch (e) {
                  console.warn('Failed to delete ElevenLabs voice for persona', audio.persona?.toString());
                }
              } catch (err) {
                console.error('Failed to delete Cloudinary TTS audio:', err);
              }
            }
            await TTSAudio.deleteMany({ testRun: testRun._id });
          } catch (audioErr) {
            console.error('Failed to clean up TTS audio:', audioErr);
          }

          await testRun.deleteOne();
        }
      }
      await test.deleteOne();
      deletedCount++;
              if (io) {
          io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
        }
    }

    // Emit Socket.IO event for real-time updates with workspace context
    if (io) {
      io.emit('test:trashEmptied', { deletedCount, workspace: req.workspaceId });
    }

    // Billing: refund deletedCount test slots back to balance (single aggregated entry)
    if (deletedCount > 0) {
      try {
        await trackUsage({
          workspaceId: req.workspaceId,
          featureId: 'tests',
          value: -deletedCount,
          idempotencyKey: `emptytesttrash_${req.workspaceId}_${Date.now()}`,
        });
      } catch (refundErr) {
        console.error('Autumn trackUsage error (empty test trash):', refundErr);
      }
    }
 
    res.json({ message: `${deletedCount} tests permanently deleted from trash`, deletedCount });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to empty test trash');
  }
};


