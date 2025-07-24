import { Request, Response } from "express";
import Project from "../models/project.model";
import { encrypt, decrypt } from '../utils/crypto';
import Test from '../models/test.model';
import TestRun from '../models/testrun.model';
import { ScreenshotOneService } from '../services/screenshotone.service';
import { CloudinaryService } from '../services/cloudinary.service';
import { deleteVoice } from '../services/elevenlabs.service';
import Persona from '../models/persona.model';
import { validateUrl, capitalizeName } from '../utils/validation';
import { 
  getUserWorkspaceRole
} from "../utils/permissions";
import { checkPermission, trackUsage } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';

function isEncrypted(val: string) {
  return typeof val === 'string' && val.split(':').length === 3;
}

// Create a new project
export const createProject = async (req: Request, res: Response) => {
  try {
    let { name, description, url, authCredentials, paymentCredentials, browserProfileId } = req.body;
    if (!name || !url) {
      return res.status(400).json({ error: "Project name and url are required." });
    }
    name = capitalizeName(name);
    if (!validateUrl(url)) {
      return res.status(400).json({ error: "Invalid project URL. Please provide a valid http(s):// URL." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (!req.workspaceId) {
      return res.status(400).json({ error: "Workspace context missing" });
    }

    // ----- Billing: ensure workspace can create a project -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'projects', // verify quota only
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Project creation limit reached', code: perm.code, balance: perm.balance });
      }
    } catch (permErr: any) {
      console.error('Autumn checkPermission error (project create):', permErr);
      // Fail-safe: block creation if billing check fails unexpectedly
      return res.status(500).json({ error: 'Billing check failed' });
    }

    // Encrypt credentials if present
    let encryptedAuth: Record<string, string> | undefined = undefined;
    if (authCredentials && typeof authCredentials === 'object') {
      encryptedAuth = {};
      for (const [k, v] of Object.entries(authCredentials)) {
        if (typeof v === 'string') encryptedAuth[k] = isEncrypted(v) ? v : encrypt(v);
      }
    }
    let encryptedPayment: Record<string, string> | undefined = undefined;
    if (paymentCredentials && typeof paymentCredentials === 'object') {
      encryptedPayment = {};
      for (const [k, v] of Object.entries(paymentCredentials)) {
        if (typeof v === 'string') encryptedPayment[k] = isEncrypted(v) ? v : encrypt(v);
      }
    }
    // Generate screenshot and upload to Cloudinary
    let previewImageUrl: string | undefined = undefined;
    try {
      const screenshotBuffer = await ScreenshotOneService.getScreenshot(url);
      previewImageUrl = await CloudinaryService.uploadScreenshotBuffer(screenshotBuffer, name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
    } catch (err) {
      previewImageUrl = undefined;
    }
    const project = await Project.create({
      name,
      description,
      url,
      authCredentials: encryptedAuth,
      paymentCredentials: encryptedPayment,
      createdBy: req.user._id,
      workspace: req.workspaceId,
      previewImageUrl,
      ...(browserProfileId ? { browserProfileId } : {}),
    });

    // Populate createdBy for Socket.IO event
    await project.populate('createdBy');
    
    // Never return decrypted credentials
    const projectObj = project.toObject();
    projectObj.authCredentials = undefined;
    projectObj.paymentCredentials = undefined;
    
    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('project:created', { ...projectObj, workspace: req.workspaceId });
    }
    
    // Deduct one project from balance (idempotent key = project id)
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'projects',
        value: 1,
        idempotencyKey: `proj_${project._id}`,
      });
    } catch (usageErr) {
      console.error('Autumn trackUsage error (project create):', usageErr);
    }

    res.status(201).json(projectObj);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create project');
  }
};

// Get all projects (admin and members: all)
export const getProjects = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can see all projects created in the workspace
    const projects = await Project.find({ 
      workspace: req.workspaceId 
    }).populate('createdBy');
    
    const accessibleProjects = [];
    
    for (const project of projects) {
      if (project.trashed !== true) {
        // Count tests and test runs for this project
        const tests = await Test.find({ project: project._id }).select('_id');
        const testsCount = tests.length;
        const testIds = tests.map(t=>t._id);
        const testRunsCount = testIds.length
          ? await TestRun.countDocuments({ test: { $in: testIds }, trashed: { $ne: true } })
          : 0;
        // Find the most recent test run for this project
        const lastTestRun = testIds.length
          ? await TestRun.findOne({ test: { $in: testIds }, trashed: { $ne: true } })
              .sort({ finishedAt: -1, createdAt: -1 })
              .select('finishedAt createdAt')
          : null;
        let lastTestRunAt = null;
        if (lastTestRun) {
          lastTestRunAt = lastTestRun.finishedAt || lastTestRun.createdAt;
        }
        const projectObj = project.toObject() as any;
        projectObj.testsCount = testsCount;
        projectObj.testRunsCount = testRunsCount;
        projectObj.lastTestRunAt = lastTestRunAt;
        // Decrypt credentials before pushing
        if (projectObj.authCredentials) {
          projectObj.authCredentials = Object.fromEntries(
            Object.entries(projectObj.authCredentials).map(([k, v]) => {
              try {
                const decrypted = decrypt(v as string);
                return [k, decrypted];
              } catch (err) {
                return [k, ''];
              }
            })
          );
        }
        if (projectObj.paymentCredentials) {
          projectObj.paymentCredentials = Object.fromEntries(
            Object.entries(projectObj.paymentCredentials).map(([k, v]) => {
              try {
                const decrypted = decrypt(v as string);
                return [k, decrypted];
              } catch (err) {
                return [k, ''];
              }
            })
          );
        }
        accessibleProjects.push(projectObj);
      }
    }
    // Sort projects by most recent activity (creation, update, or test run)
    accessibleProjects.sort((a, b) => {
      // Get the most recent timestamp for each project
      const getRecentTimestamp = (project: any) => {
        const timestamps = [];
        
        // Add creation timestamp
        if (project.createdAt) {
          timestamps.push(new Date(project.createdAt).getTime());
        }
        
        // Add update timestamp (for restored projects)
        if (project.updatedAt) {
          timestamps.push(new Date(project.updatedAt).getTime());
        }
        
        // Add last test run timestamp
        if (project.lastTestRunAt) {
          timestamps.push(new Date(project.lastTestRunAt).getTime());
        }
        
        // Return the most recent timestamp
        return Math.max(...timestamps);
      };
      
      const aTimestamp = getRecentTimestamp(a);
      const bTimestamp = getRecentTimestamp(b);
      
      // Sort by most recent timestamp (descending)
      return bTimestamp - aTimestamp;
    });
    res.json(accessibleProjects);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch projects');
  }
};

// Get a single project by ID (admin and members: any)
export const getProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view any project in the workspace
    
    // Decrypt credentials before returning
    const projectObj = project.toObject();
    if (projectObj.authCredentials) {
      projectObj.authCredentials = Object.fromEntries(
        Object.entries(projectObj.authCredentials).map(([k, v]) => {
          try {
            const decrypted = decrypt(v as string);
            return [k, decrypted];
          } catch (err) {
            return [k, ''];
          }
        })
      );
    }
    if (projectObj.paymentCredentials) {
      projectObj.paymentCredentials = Object.fromEntries(
        Object.entries(projectObj.paymentCredentials).map(([k, v]) => {
          try {
            const decrypted = decrypt(v as string);
            return [k, decrypted];
          } catch (err) {
            return [k, ''];
          }
        })
      );
    }
    res.json(projectObj);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get project');
  }
};

// Update a project (admin and members: any)
export const updateProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only update projects they created themselves
    if (userRole === 'member' && project.createdBy.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    let { name, description, url, authCredentials, paymentCredentials, browserProfileId } = req.body;
    let urlChanged = false;
    if (name !== undefined) project.name = capitalizeName(name);
    if (description !== undefined) project.description = description;
    if (url !== undefined && url !== project.url) {
      if (!validateUrl(url)) {
        return res.status(400).json({ error: "Invalid project URL. Please provide a valid http(s):// URL." });
      }
      project.url = url;
      urlChanged = true;
    }
    if (authCredentials !== undefined) {
      // Replace credentials with new/updated ones (removes deleted/renamed keys)
      const encryptedAuth: Record<string, string> = {};
      for (const [k, v] of Object.entries(authCredentials)) {
        if (typeof v === 'string') encryptedAuth[k] = isEncrypted(v) ? v : encrypt(v);
      }
      project.authCredentials = encryptedAuth;
    }
    if (paymentCredentials !== undefined) {
      const encryptedPayment: Record<string, string> = {};
      for (const [k, v] of Object.entries(paymentCredentials)) {
        if (typeof v === 'string') encryptedPayment[k] = isEncrypted(v) ? v : encrypt(v);
      }
      project.paymentCredentials = encryptedPayment;
    }
    if (browserProfileId !== undefined) {
      // Allow clearing by passing empty string/null
      if (browserProfileId) {
        (project as any).browserProfileId = browserProfileId;
      } else {
        (project as any).browserProfileId = undefined;
      }
    }
    // If URL changed, regenerate screenshot
    if (urlChanged) {
      // Preserve old preview URL to delete after successful replacement
      const oldPreviewUrl = project.previewImageUrl;
      try {
        const screenshotBuffer = await ScreenshotOneService.getScreenshot(project.url);
        const newPreviewUrl = await CloudinaryService.uploadScreenshotBuffer(
          screenshotBuffer,
          project.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now()
        );
        project.previewImageUrl = newPreviewUrl;

        // Delete previous preview image if it existed
        if (oldPreviewUrl) {
          try {
            const matches = oldPreviewUrl.match(/\/project_previews\/([^\.\/]+)\./);
            if (matches && matches[1]) {
              const publicId = `project_previews/${matches[1]}`;
              await CloudinaryService.deleteAvatar(publicId);
            }
          } catch (delErr) {
            console.error('Failed to delete old project preview image from Cloudinary:', delErr);
          }
        }
      } catch (err) {
        // Keep existing preview image if new generation failed
        console.error('Failed to regenerate project preview image:', err);
      }
    }
    await project.save();
    // Never return decrypted credentials
    const projectObj = project.toObject();
    projectObj.authCredentials = undefined;
    projectObj.paymentCredentials = undefined;
    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('project:updated', { ...projectObj, workspace: req.workspaceId });
    }
    res.json(projectObj);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update project');
  }
};

// Delete a project (admin and members: any)
export const deleteProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only delete projects they created themselves
    if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    const io = req.app.get('io');
    const deleteTests = req.query.deleteTests === 'true';
    
    if (deleteTests) {
      // Delete all tests, test runs, and artifacts associated with the project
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

          // Delete cached TTS audio for this test run
          try {
            const TTSAudio = (await import('../models/ttsAudio.model')).default;
            const audios = await TTSAudio.find({ testRun: testRun._id });
            for (const audio of audios) {
              try {
                const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                if (m && m[1]) {
                  await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                  try {
                    const personaDoc = await Persona.findById(audio.persona);
                    if (personaDoc?.elevenLabsVoiceId) await deleteVoice(personaDoc.elevenLabsVoiceId);
                  } catch {}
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
        await test.deleteOne();
        if (io) {
          io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
        }
      }
    }

    // Delete preview image from Cloudinary if exists
    if (project.previewImageUrl) {
      try {
        // Extract publicId from Cloudinary URL (project_previews/filename)
        const matches = project.previewImageUrl.match(/\/project_previews\/([^\.\/]+)\./);
        if (matches && matches[1]) {
          const publicId = `project_previews/${matches[1]}`;
          await CloudinaryService.deleteAvatar(publicId);
        }
      } catch (err) {
        // Log error but continue deletion
        console.error('Failed to delete project preview image from Cloudinary:', err);
      }
    }

    await project.deleteOne();
    // Emit Socket.IO event for real-time updates with workspace context
    if (io) {
      io.emit('project:deleted', { _id: req.params.id, workspace: req.workspaceId });
    }

    // Billing: refund one project slot back to the workspace balance
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'projects',
        value: -1,
        idempotencyKey: `delproj_${project._id}`,
      });
    } catch (refundErr) {
      console.error('Autumn trackUsage error (project delete):', refundErr);
    }

    res.json({ message: "Project deleted" });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete project');
  }
};

// Move a project to trash (soft delete)
export const moveProjectToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only trash projects they created themselves
    if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    project.trashed = true;
    await project.save();
    // Emit Socket.IO event for real-time updates with workspace context
    const io = req.app.get('io');
    if (io) {
      io.emit('project:trashed', { ...project.toObject(), workspace: req.workspaceId });
    }
    res.json({ message: "Project moved to trash", project });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to move project to trash');
  }
};

// Restore a project from trash
export const restoreProjectFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Members can only restore projects they created themselves
    if (userRole === 'member' && project.createdBy._id.toString() !== req.user._id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    project.trashed = false;
    await project.save();
    
    // Emit event with workspace context
    const io = req.app.get('io');
    if (io) io.emit('project:updated', { ...project.toObject(), workspace: req.workspaceId });
    
    res.json({ message: 'Project restored', project });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to restore project from trash');
  }
};

// Get total projects count (analytics)
export const getProjectsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can see count of all projects in the workspace
    const count = await Project.countDocuments({ 
      workspace: req.workspaceId,
      trashed: { $ne: true }
    });
    
    res.json({ count });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get projects count');
  }
};

// Get trashed projects (admin and members: all)
export const getTrashedProjects = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can see all trashed projects created in the workspace
    const trashedProjects = await Project.find({ 
      workspace: req.workspaceId,
      trashed: true 
    }).populate('createdBy');
    
    res.json(trashedProjects);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get trashed projects');
  }
};

// Empty trash - permanently delete all trashed projects for the user's workspace
export const emptyProjectTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    let trashedProjects;
    
    if (userRole === 'admin') {
      // Admins can delete all trashed projects in their workspace
      trashedProjects = await Project.find({ 
        workspace: req.workspaceId,
        trashed: true 
      });
    } else {
      // Members can only delete trashed projects they created themselves in this workspace
      trashedProjects = await Project.find({ 
        createdBy: req.user._id,
        workspace: req.workspaceId,
        trashed: true 
      });
    }

    const deleteTests = req.query.deleteTests === 'true';
    let deletedCount = 0;
    const io = req.app.get('io');

    for (const project of trashedProjects) {
      if (deleteTests) {
        // Delete all tests, test runs, and artifacts associated with the project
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

            // Delete cached TTS audio for this test run
            try {
              const TTSAudio = (await import('../models/ttsAudio.model')).default;
              const audios = await TTSAudio.find({ testRun: testRun._id });
              for (const audio of audios) {
                try {
                  const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                  if (m && m[1]) {
                    await CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                    try {
                      const personaDoc = await Persona.findById(audio.persona);
                      if (personaDoc?.elevenLabsVoiceId) await deleteVoice(personaDoc.elevenLabsVoiceId);
                    } catch {}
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
          await test.deleteOne();
          if (io) {
            io.emit('test:deleted', { _id: test._id, workspace: req.workspaceId });
          }
        }
      }

      // Delete preview image from Cloudinary if exists
      if (project.previewImageUrl) {
        try {
          // Extract publicId from Cloudinary URL (project_previews/filename)
          const matches = project.previewImageUrl.match(/\/project_previews\/([^\.\/]+)\./);
          if (matches && matches[1]) {
            const publicId = `project_previews/${matches[1]}`;
            await CloudinaryService.deleteAvatar(publicId);
          }
        } catch (err) {
          // Log error but continue deletion
          console.error('Failed to delete project preview image from Cloudinary:', err);
        }
      }

      await project.deleteOne();
      deletedCount++;
      
      if (io) {
        io.emit('project:deleted', { _id: project._id, workspace: req.workspaceId });
      }
    }

    // Emit Socket.IO event for real-time updates with workspace context
    if (io) {
      io.emit('project:trashEmptied', { deletedCount, workspace: req.workspaceId });
    }

    // Billing: refund deletedCount project slots
    if (deletedCount > 0) {
      try {
        await trackUsage({
          workspaceId: req.workspaceId,
          featureId: 'projects',
          value: -deletedCount,
          idempotencyKey: `emptyprojtrash_${req.workspaceId}_${Date.now()}`,
        });
      } catch (refundErr) {
        console.error('Autumn trackUsage error (empty project trash):', refundErr);
      }
    }
 
    res.json({ message: `${deletedCount} projects permanently deleted from trash`, deletedCount });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to empty project trash');
  }
};

// Get all tests for a project
export const getProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.projectId).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view tests for any project in the workspace
    
    const tests = await Test.find({ project: req.params.projectId, trashed: { $ne: true } });
    res.json(tests);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get project tests');
  }
};

// Get all testruns for a project
export const getProjectTestruns = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const project = await Project.findById(req.params.projectId).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    
    // Check if project belongs to the current workspace
    if (project.workspace?.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Get user's role in this workspace
    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) {
      return res.status(403).json({ error: "Access denied to this workspace" });
    }
    
    // Both admins and members can view test runs for any project in the workspace

    // Get all tests for this project (non-trashed)
    const tests = await Test.find({ project: req.params.projectId, trashed: { $ne: true } }).select('_id');
    const testIds = tests.map(t => t._id);

    // Fetch runs in a lean, lightweight query
    const runDocs = await TestRun.find({ test: { $in: testIds }, trashed: { $ne: true } })
      .select('_id status browserUseStatus scheduledFor persona analysis test')
      .populate({ path: 'persona', select: 'name avatarUrl' })
      .lean();

    // Transform response
    const result = runDocs.map((tr: any) => ({
      _id: tr._id,
      personaName: tr.persona && typeof tr.persona === 'object' ? tr.persona.name : undefined,
      personaAvatarUrl: tr.persona && typeof tr.persona === 'object' ? tr.persona.avatarUrl : undefined,
      status: tr.status,
      browserUseStatus: tr.browserUseStatus,
      scheduledFor: tr.scheduledFor,
      analysis: tr.analysis,
      test: tr.test?.toString?.() || String(tr.test),
    }));

    // Sort newest-first using ObjectId timestamp
    const getTs = (id: any) => parseInt(String(id).substring(0, 8), 16) * 1000;
    result.sort((a, b) => getTs(b._id) - getTs(a._id));

    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get project testruns');
  }
}; 

export const createProjectAuthSession = async (req: Request, res: Response) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url) return res.status(400).json({ error: 'url required' });

    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Only workspace admins can record an auth session (they hold credentials)
    const role = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (role !== 'admin') {
      return res.status(403).json({ error: 'Only workspace admins can record authentication sessions' });
    }

    // Build allowed domains array
    const allowedDomains: string[] = [];
    try {
      const urlObj = new URL(url);
      allowedDomains.push(urlObj.hostname);
    } catch {}
    allowedDomains.push('accounts.google.com');

    // Browser profile to isolate this interactive session
    const {
      runBrowserUseTask,
      getBrowserUseTask,
      createBrowserProfile,
    } = await import('../services/browseruse.service');

    let profileId: string | undefined;
    try {
      const profileResp = await createBrowserProfile({
        profile_name: `auth-${Date.now()}`,
        persist: true,
        ad_blocker: true,
        proxy: true,
        proxy_country_code: 'us',
        browser_viewport_width: 1280,
        browser_viewport_height: 960,
      });
      profileId = profileResp.profile_id || profileResp.id || profileResp._id;
    } catch (err) {
      console.warn('Failed to create Browser-Use profile for auth session:', (err as Error).message);
    }

    const buTask = await runBrowserUseTask({
      task: `Open ${url} and wait for the user to complete login`,
      allowedDomains,
      saveBrowserData: true,
      browserViewportWidth: 1280,
      browserViewportHeight: 960,
      browserProfileId: profileId,
    });

    const taskId = buTask.id || buTask.task_id || buTask._id;
    if (!taskId) return res.status(500).json({ error: 'Failed to create Browser-Use task' });

    // Poll for live_url availability (max ~5s)
    let liveUrl: string | undefined = undefined;
    for (let i = 0; i < 5; i++) {
      const taskDet = await getBrowserUseTask(taskId);
      liveUrl = taskDet.live_url || taskDet.liveUrl;
      if (liveUrl) break;
      await new Promise(r=>setTimeout(r,1000));
    }

    res.status(201).json({ live_url: liveUrl || null, taskId, browserProfileId: profileId });

  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to start auth session');
  }
}; 

// Complete auth session: simply verify that browser data exists so the
// persistent Browser-Use profile is valid. No cookies are extracted or stored
// in the database – the profile itself now holds the session.
export const finishProjectAuthSession = async (req: Request, res: Response) => {
  try {
    const { taskId } = req.params as { taskId?: string };
    const { browserProfileId } = req.body as { browserProfileId?: string };

    if (!taskId) return res.status(400).json({ error: 'taskId param required' });

    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    const role = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (role !== 'admin') {
      return res.status(403).json({ error: 'Only workspace admins can finish authentication sessions' });
    }

    // We still hit the task once to make sure the browser data was saved; this
    // gives early feedback if the user forgot to log in.
    const { getBrowserUseTask } = await import('../services/browseruse.service');
    const taskDetails = await getBrowserUseTask(taskId);
    const cookies = taskDetails?.browser_data?.cookies || [];
    if (!Array.isArray(cookies) || cookies.length === 0) {
      return res.status(400).json({ error: 'No cookies found in task. Did you complete login?' });
    }

    // Profile is kept (persist=true) so we do not delete it.

    res.json({ ok: true, browserProfileId });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to finish auth session');
  }
}; 