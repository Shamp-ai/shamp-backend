import { Request, Response } from "express";
import Persona from "../models/persona.model";
import { extractPersonasFromFile } from '../services/persona.service';
import { DicebearService } from '../services/dicebear.service';
import { CloudinaryService } from '../services/cloudinary.service';
import { capitalizeName } from "../utils/validation";
import { checkPermission, trackUsage } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';
import { 
  checkWorkspaceAccess,
  getWorkspacePersonas
} from "../utils/permissions";
import { OpenAIImageService } from '../services/openaiImage.service';
import { createAgentProfile, updateAgentProfile, deleteAgentProfile } from '../services/browseruse.service';
import { buildAgentProfileSystemPromptExtension } from '../prompts/agentProfile.prompts';
import Project from '../models/project.model';

// Create a new persona
export const createPersona = async (req: Request, res: Response) => {
  try {
    const { name, description, goals, frustrations, traits, background, preferredDevices, gender, projectId } = req.body;
    const capitalizedName = capitalizeName(name);
    if (!capitalizedName || !description) {
      return res.status(400).json({ error: "Persona name and description are required." });
    }
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // ----- Billing: ensure workspace can create a persona -----
    try {
      const perm = await checkPermission(req.workspaceId, { featureId: 'personas' });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Persona creation limit reached', code: perm.code, balance: perm.balance });
      }
    } catch (permErr:any) {
      console.error('Billing checkPermission error (create persona):', permErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }

    // Generate avatar using DiceBear only
    const personaData = { name: capitalizedName, gender, traits, background, description, goals, frustrations, preferredDevices };
    let avatarUrl = '';
    try {
      const avatarSvg = await DicebearService.generateAvatarSvg(personaData);
      avatarUrl = await CloudinaryService.uploadAvatarSvg(
        avatarSvg,
        capitalizedName.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now()
      );
    } catch {
      avatarUrl = '';
    }

    // Resolve project & allowed domains (optional)
    let projectDoc: any | null = null;
    let allowedDomains: string[] | undefined;
    if (projectId) {
      try {
        projectDoc = await Project.findById(projectId);
        if (!projectDoc) {
          return res.status(400).json({ error: 'Invalid projectId' });
        }
        if (projectDoc.workspace && projectDoc.workspace.toString() !== req.workspaceId) {
          return res.status(403).json({ error: 'Project does not belong to this workspace' });
        }
        try {
          const host = new URL(projectDoc.url).hostname;
          if (host) allowedDomains = [host];
        } catch {}
        // Include common OAuth provider domains so login redirects work (match test-run core)
        const oauthDomains = [
          'accounts.google.com',
          'www.facebook.com',
          'github.com',
          'login.microsoftonline.com',
        ];
        oauthDomains.forEach((d) => {
          if (!allowedDomains) allowedDomains = [];
          if (!allowedDomains.includes(d)) allowedDomains.push(d);
        });
      } catch (projErr) {
        return res.status(400).json({ error: 'Failed to resolve project for persona' });
      }
    }

    // 3. Optionally create a Browser-Use Agent Profile for this persona
    let agentProfileId: string | undefined;
    try {
      const systemExtension = buildAgentProfileSystemPromptExtension({
        name: capitalizedName,
        description,
        goals,
        frustrations,
        background,
      });
      const agentProfile = await createAgentProfile({
        name: capitalizedName,
        description: `Agent profile for persona ${capitalizedName}`,
        highlight_elements: false,
        thinking: true,
        vision: true,
        custom_system_prompt_extension: systemExtension,
        ...(allowedDomains && allowedDomains.length ? { allowed_domains: allowedDomains } : {}),
      });
      agentProfileId = agentProfile?.id || agentProfile?.agentProfileId || agentProfile?.agent_profile_id;
    } catch (apErr) {
      // Non-fatal: creation can proceed without an agent profile
      console.warn('Failed to create Browser-Use agent profile:', apErr);
    }

    // 4. Create persona with avatarUrl and agentProfileId
    const persona = await Persona.create({
      name: capitalizedName,
      description,
      goals,
      frustrations,
      traits,
      background,
      preferredDevices,
      gender,
      createdBy: req.user._id,
      workspace: req.workspaceId,
      avatarUrl,
      ...(projectDoc ? { project: projectDoc._id } : {}),
      ...(agentProfileId ? { agentProfileId } : {}),
    });
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
    }

    // Deduct 1 unit from personas quota (idempotent)
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'personas',
        value: 1,
        idempotencyKey: `persona_${persona._id}`,
      });
    } catch (usageErr) {
      console.error('Autumn trackUsage error (create persona):', usageErr);
    }

    res.status(201).json(persona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create persona');
  }
};

// Get all personas (admin and members: all)
export const getPersonas = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get all personas for this workspace
    const workspacePersonas = await getWorkspacePersonas(req.workspaceId);
    const sortedPersonas = workspacePersonas.sort((a, b) => 
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    
    res.json(sortedPersonas);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch personas');
  }
};

// Get a single persona by ID (admin and members: any)
export const getPersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    
    // Prefer direct workspace linkage when available
    if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Legacy fallback using creator membership
    const creator = persona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    res.json(persona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch persona');
  }
};

// Update a persona (admin and members: any)
export const updatePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    
    // Workspace check first
    if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const creator = persona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { name, description, goals, frustrations, traits, background, preferredDevices, gender, regenerateAvatar, projectId } = req.body;
    if (name !== undefined) persona.name = name;
    if (description !== undefined) persona.description = description;
    if (goals !== undefined) persona.goals = goals;
    if (frustrations !== undefined) persona.frustrations = frustrations;
    if (traits !== undefined) persona.traits = traits;
    if (background !== undefined) persona.background = background;
    if (preferredDevices !== undefined) persona.preferredDevices = preferredDevices;
    if (gender !== undefined) persona.gender = gender;

    // Optionally update project link and compute allowed_domains
    let allowedDomains: string[] | undefined;
    if (projectId !== undefined) {
      if (!projectId) {
        // clearing project
        (persona as any).project = undefined;
      } else {
        const projectDoc = await Project.findById(projectId);
        if (!projectDoc) {
          return res.status(400).json({ error: 'Invalid projectId' });
        }
        if (projectDoc.workspace && projectDoc.workspace.toString() !== req.workspaceId) {
          return res.status(403).json({ error: 'Project does not belong to this workspace' });
        }
        (persona as any).project = projectDoc._id;
        try {
          const host = new URL(projectDoc.url).hostname;
          if (host) allowedDomains = [host];
        } catch {}
      }
    } else if ((persona as any).project) {
      // Recompute allowedDomains from existing project if any updates touched name/desc etc.
      try {
        const projectDoc = await Project.findById((persona as any).project);
        if (projectDoc?.url) {
          const host = new URL(projectDoc.url).hostname;
          if (host) allowedDomains = [host];
        }
      } catch {}
    }

    // Backfill workspace for legacy personas
    if (!persona.workspace) {
      (persona as any).workspace = req.workspaceId;
    }

    // Optionally regenerate avatar if requested or if avatar missing
    if (regenerateAvatar) {
      const personaDataForAvatar = {
        name: persona.name,
        gender: persona.gender,
        traits: persona.traits,
        background: persona.background,
        description: persona.description,
        goals: persona.goals,
        frustrations: persona.frustrations,
        preferredDevices: persona.preferredDevices,
      } as any;

      try {
        const svg = await DicebearService.generateAvatarSvg(personaDataForAvatar);
        if (persona.avatarUrl) {
          const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
          if (matches && matches[1]) {
            await CloudinaryService.deleteAvatar(`personas/${matches[1]}`);
          }
        }
        persona.avatarUrl = await CloudinaryService.uploadAvatarSvg(
          svg,
          persona.name.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now()
        );
      } catch {}
    }

    // Update Browser-Use Agent Profile if present
    try {
      if ((persona as any).agentProfileId) {
        const systemExtension = buildAgentProfileSystemPromptExtension({
          name: persona.name,
          description: persona.description,
          goals: persona.goals,
          frustrations: persona.frustrations,
          background: persona.background,
        });
        await updateAgentProfile((persona as any).agentProfileId, {
          name: persona.name,
          description: `Agent profile for persona ${persona.name}`,
          custom_system_prompt_extension: systemExtension,
          ...(allowedDomains && allowedDomains.length ? { allowed_domains: allowedDomains } : {}),
        });
      }
    } catch (err) {
      console.warn('Failed to update Browser-Use agent profile:', err);
    }

    await persona.save();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:updated', { ...persona.toObject(), workspace: req.workspaceId });
    }
    res.json(persona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update persona');
  }
};

// Delete a persona (admin and members: any)
export const deletePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    
    // Workspace check first
    if (persona.workspace && persona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const creator = persona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Prevent deletion if persona is referenced by any tests in this workspace
    try {
      const Test = (await import('../models/test.model')).default;
      const inUseCount = await Test.countDocuments({
        workspace: req.workspaceId,
        $or: [
          { personas: (persona as any)._id },
          // legacy field safeguard
          { persona: (persona as any)._id },
        ],
      });
      if (inUseCount > 0) {
        return res.status(409).json({
          error: 'Cannot delete persona: it is currently used by one or more tests',
          testsUsingPersona: inUseCount,
        });
      }
    } catch (checkErr) {
      // If we fail to check usage, be safe and block deletion
      return res.status(500).json({ error: 'Failed to verify persona usage in tests' });
    }
    // Delete avatar from Cloudinary if exists
    if (persona.avatarUrl) {
      try {
        // Extract public ID from Cloudinary URL
        const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
        if (matches && matches[1]) {
          const publicId = `personas/${matches[1]}`;
          await CloudinaryService.deleteAvatar(publicId);
        }
      } catch (err) {
        // Log error but continue deletion
        console.error('Failed to delete avatar from Cloudinary:', err);
      }
    }
    // Attempt to delete Browser-Use Agent Profile if linked
    if ((persona as any).agentProfileId) {
      try {
        await deleteAgentProfile((persona as any).agentProfileId);
      } catch (err) {
        console.warn('Failed to delete Browser-Use agent profile:', err);
      }
    }

    // Before deleting persona, remove reference from any batch persona
    const BatchPersona = (await import('../models/batchPersona.model')).default;
    const batch = await BatchPersona.findOne({ personas: persona._id });
    if (batch) {
      batch.personas = batch.personas.filter((pid: any) => pid.toString() !== (persona as any)._id.toString());
      if (batch.personas.length === 0) {
        await batch.deleteOne();
        const ioDel = req.app.get('io');
        if (ioDel) {
          ioDel.emit('batchPersona:deleted', { _id: (batch as any)._id.toString(), workspace: req.workspaceId });
        }
      } else {
        await batch.save();
        const ioUpdate = req.app.get('io');
        if (ioUpdate) {
          ioUpdate.emit('batchPersona:updated', { ...batch.toObject(), workspace: req.workspaceId });
        }
      }
    }
    await persona.deleteOne();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:deleted', { _id: req.params.id, workspace: req.workspaceId });
    }

    // Billing: refund 1 persona slot
    try {
      await trackUsage({
        workspaceId: req.workspaceId,
        featureId: 'personas',
        value: -1,
        idempotencyKey: `delpers_${(persona as any)._id}`,
      });
    } catch (refundErr) {
      console.error('Autumn trackUsage error (delete persona):', refundErr);
    }

    res.json({ message: "Persona deleted" });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete persona');
  }
};

export const uploadPersonaDocument = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    const personas = await extractPersonasFromFile(req.file.buffer, req.file.mimetype);
    if (!Array.isArray(personas) || !personas.length) {
      return res.status(400).json({ error: "No personas found in document" });
    }

    // ----- Billing: ensure workspace has enough quota for bulk personas -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'personas',
        requiredBalance: personas.length,
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Persona creation limit reached', code: perm.code, balance: perm.balance });
      }
    } catch (permErr:any) {
      console.error('Billing checkPermission error (upload personas):', permErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }
    // Pre-validate and create Persona documents
    const createdPersonas = [];
    const errors = [];
    const io = req.app.get('io');
    for (const [i, p] of personas.entries()) {
      if (!p.name || !p.description) {
        errors.push({ index: i, error: 'Missing required field: name or description', persona: p });
        continue;
      }
      try {
        const persona = await Persona.create({
          name: p.name,
          description: p.description,
          goals: p.goals,
          frustrations: p.frustrations,
          traits: p.traits,
          background: p.background,
          preferredDevices: p.preferredDevices,
          gender: p.gender,
          createdBy: req.user._id,
          workspace: req.workspaceId,
        });
        createdPersonas.push(persona);
        // Emit real-time event for each created persona
        if (io) {
          io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
        }
      } catch (err) {
        errors.push({ index: i, error: (err as Error).message, persona: p });
      }
    }
    // Deduct credits equal to successfully created personas
    try {
      if (createdPersonas.length > 0) {
        await trackUsage({
          workspaceId: req.workspaceId,
          featureId: 'personas',
          value: createdPersonas.length,
          idempotencyKey: `uploadpers_${Date.now()}_${req.user._id}`,
        });
      }
    } catch (usageErr) {
      console.error('Autumn trackUsage error (upload personas):', usageErr);
    }

    res.status(201).json({ created: createdPersonas, errors });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to upload persona document');
  }
}; 

// Get total personas count (analytics)
export const getPersonasCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    // Get all personas for this workspace
    const workspacePersonas = await getWorkspacePersonas(req.workspaceId);
    const count = workspacePersonas.length;
    
    res.json({ count });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get personas count');
  }
};    

export const cancelPersonaCreation = async (req: Request, res: Response) => {
  // This essentially performs the same work as deletePersona but is given a dedicated
  // semantic name so the client can explicitly call it when a streamed / progressive
  // persona-generation flow needs to be aborted.
  // We purposely keep the implementation separate to make future behavioural changes
  // (e.g. partial clean-up, different billing refund logic) easier.
  return deletePersona(req, res);
}; 