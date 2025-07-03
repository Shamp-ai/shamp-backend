import { Request, Response } from "express";
import Project from "../models/project.model";
import { encrypt, decrypt } from '../utils/crypto';
import User from '../models/user.model';
import Test from '../models/test.model';
import TestRun from '../models/testrun.model';
import { ScreenshotOneService } from '../services/screenshotone.service';
import { CloudinaryService } from '../services/cloudinary.service';
import { validateUrl, capitalizeName } from '../utils/validation';

function isEncrypted(val: string) {
  return typeof val === 'string' && val.split(':').length === 3;
}

// Create a new project
export const createProject = async (req: Request, res: Response) => {
  try {
    let { name, description, url, authCredentials, paymentCredentials } = req.body;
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
      previewImageUrl,
    });
    // Never return decrypted credentials
    const projectObj = project.toObject();
    projectObj.authCredentials = undefined;
    projectObj.paymentCredentials = undefined;
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('project:created', projectObj);
    }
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
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const allProjects = await Project.find().populate('createdBy');
    const accessibleProjects = [];
    for (const project of allProjects) {
      const creator = project.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      let isAccessible = false;
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          isAccessible = true;
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          isAccessible = true;
        }
      }
      if (isAccessible && project.trashed !== true) {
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
    // Sort projects by most recent lastTestRunAt (descending)
    accessibleProjects.sort((a, b) => {
      if (a.lastTestRunAt && b.lastTestRunAt) {
        return new Date(b.lastTestRunAt).getTime() - new Date(a.lastTestRunAt).getTime();
      }
      if (a.lastTestRunAt) return -1;
      if (b.lastTestRunAt) return 1;
      // Fallback: sort by _id string comparison
      return b._id.toString().localeCompare(a._id.toString());
    });
    res.json(accessibleProjects);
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
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    const creator = project.createdBy as any;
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a project (admin and members: any)
export const updateProject = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    const creator = project.createdBy as any;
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
    let { name, description, url, authCredentials, paymentCredentials } = req.body;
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
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('project:updated', projectObj);
    }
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
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    const creator = project.createdBy as any;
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
          await testRun.deleteOne();
          if (io) {
            io.emit('testRun:deleted', { _id: testRun._id });
          }
        }
        await test.deleteOne();
        if (io) {
          io.emit('test:deleted', { _id: test._id });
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
    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('project:deleted', { _id: req.params.id });
    }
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
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    const creator = project.createdBy as any;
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
    project.trashed = true;
    await project.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('project:trashed', project.toObject());
    }
    res.json({ message: "Project moved to trash", project });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Restore a project from trash
export const restoreProjectFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const project = await Project.findById(req.params.id).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
    const creator = project.createdBy as any;
    const owningAdminId = (!creator.invitedBy ? creator._id : creator.invitedBy).toString();
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: "User not found" });
    const requesterAdminId = (!requestingUser.invitedBy ? requestingUser._id : requestingUser.invitedBy).toString();
    if (owningAdminId !== requesterAdminId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    project.trashed = false;
    await project.save();
    // Emit event
    const io = req.app.get('io');
    if (io) io.emit('project:updated', project.toObject());
    res.json({ message: 'Project restored', project });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get total projects count (analytics)
export const getProjectsCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // Find all projects accessible to this user (same logic as getProjects)
    const allProjects = await Project.find().populate('createdBy');
    let count = 0;
    for (const project of allProjects) {
      const creator = project.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      let isAccessible = false;
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          isAccessible = true;
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          isAccessible = true;
        }
      }
      if (isAccessible && project.trashed !== true) {
        count++;
      }
    }
    res.json({ count });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get trashed projects (admin and members: all)
export const getTrashedProjects = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const allProjects = await Project.find().populate('createdBy');
    const trashedProjects = [];
    for (const project of allProjects) {
      const creator = project.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      let isAccessible = false;
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          isAccessible = true;
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          isAccessible = true;
        }
      }
      if (isAccessible && project.trashed === true) {
        trashedProjects.push(project);
      }
    }
    res.json(trashedProjects);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Empty trash - permanently delete all trashed projects for the user's admin group
export const emptyProjectTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch only projects that ARE trashed and belong to this admin group
    const trashedProjects = await Project.find({ trashed: true }).populate('createdBy');

    const accessible = trashedProjects.filter(project => {
      const creator = project.createdBy as any;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return (!requestingUser.invitedBy && requestingUser._id.toString() === owningAdminId) ||
             (requestingUser.invitedBy && requestingUser.invitedBy.toString() === owningAdminId);
    });

    const deleteTests = req.query.deleteTests === 'true';
    let deletedCount = 0;
    const io = req.app.get('io');

    for (const project of accessible) {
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
            await testRun.deleteOne();
            if (io) {
              io.emit('testRun:deleted', { _id: testRun._id });
            }
          }
          await test.deleteOne();
          if (io) {
            io.emit('test:deleted', { _id: test._id });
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
        io.emit('project:deleted', { _id: project._id });
      }
    }

    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('project:trashEmptied', { deletedCount });
    }

    res.json({ message: `${deletedCount} projects permanently deleted from trash`, deletedCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all tests for a project
export const getProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const project = await Project.findById(req.params.projectId).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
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
    const tests = await Test.find({ project: req.params.projectId, trashed: { $ne: true } });
    res.json(tests);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all testruns for a project
export const getProjectTestruns = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const project = await Project.findById(req.params.projectId).populate('createdBy');
    if (!project) return res.status(404).json({ error: "Project not found" });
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

    // Get all tests for this project (non-trashed)
    const tests = await Test.find({ project: req.params.projectId, trashed: { $ne: true } }).select('_id');
    const testIds = tests.map(t => t._id);

    // Fetch runs in a lean, lightweight query
    const runDocs = await TestRun.find({ test: { $in: testIds }, trashed: { $ne: true } })
      .select('_id status browserUseStatus scheduledFor persona analysis test')
      .populate({ path: 'persona', select: 'name' })
      .lean();

    // Transform response
    const result = runDocs.map((tr: any) => ({
      _id: tr._id,
      personaName: tr.persona && typeof tr.persona === 'object' ? tr.persona.name : undefined,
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
    res.status(500).json({ error: (err as Error).message });
  }
}; 