import { Request, Response } from 'express';
import { generateBatchPersona } from '../services/batchPersona.service';
import { capitalizeName } from "../utils/validation";
import mongoose from 'mongoose';
import BatchPersona from '../models/batchPersona.model';
import { CloudinaryService } from '../services/cloudinary.service';
import Persona from '../models/persona.model';
import { 
  checkWorkspaceAccess,
  getWorkspaceBatchPersonas
} from "../utils/permissions";
import { checkPermission } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';
import { createAgentProfile, deleteAgentProfile } from '../services/browseruse.service';
import { buildAgentProfileSystemPromptExtension } from '../prompts/agentProfile.prompts';

export const createBatchPersona = async (req: Request, res: Response) => {
  try {
    const { count, name, description, targetAudience, diversity, requiredFields, additionalContext } = req.body;
    const capitalizedName = capitalizeName(name);
    if (!count || !capitalizedName || !description) {
      return res.status(400).json({ error: 'count, name, and description are required.' });
    }
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // ----- Billing: feature-flag check for batch persona creation (boolean) -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'batch_personas', // boolean feature – no balance deduction
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Batch persona creation feature not available on current plan', code: perm.code });
      }
    } catch (billErr: any) {
      console.error('Billing check failed (createBatchPersona):', billErr);
      return res.status(500).json({ error: 'Billing check failed' });
    }
    const batchPersona = await generateBatchPersona({
      count,
      name: capitalizedName,
      description,
      targetAudience,
      diversity,
      requiredFields,
      additionalContext,
      createdBy: new mongoose.Types.ObjectId(req.user._id),
      workspace: new mongoose.Types.ObjectId(req.workspaceId),
    });
    // After generation, create Browser-Use Agent Profiles for each created persona (best-effort)
    try {
      if (Array.isArray((batchPersona as any).personas) && (batchPersona as any).personas.length > 0) {
        const personaDocs = await Persona.find({ _id: { $in: (batchPersona as any).personas } });
        // Fetch workspace default maxAgentSteps
        let maxAgentSteps = 50;
        try {
          const Workspace = (await import('../models/workspace.model')).default;
          const workspace = await Workspace.findById(req.workspaceId);
          if (workspace && (workspace as any).maxAgentStepsDefault) {
            maxAgentSteps = (workspace as any).maxAgentStepsDefault;
          }
        } catch {}
        for (const p of personaDocs) {
          try {
            const systemExtension = buildAgentProfileSystemPromptExtension({
              name: p.name,
              description: p.description,
              goals: p.goals,
              frustrations: p.frustrations,
              background: p.background,
            });
            const agentProfile = await createAgentProfile({
              name: p.name,
              description: `Agent profile for persona ${p.name}`,
              highlight_elements: false,
              thinking: true,
              vision: true,
              custom_system_prompt_extension: systemExtension,
              max_agent_steps: maxAgentSteps,
            });
            const agentProfileId = agentProfile?.id;
            if (agentProfileId) {
              (p as any).agentProfileId = agentProfileId;
              await p.save();
            }
          } catch (apErr) {
            console.warn('createBatchPersona: failed to create agent profile for persona', p._id?.toString?.(), apErr);
          }
        }
      }
    } catch (outerErr) {
      console.warn('createBatchPersona: agent profile creation loop failed', outerErr);
    }
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:created', { ...batchPersona.toObject(), workspace: req.workspaceId });
      // Emit persona:created for each persona in the batch
      if (Array.isArray(batchPersona.personas)) {
        // Populate personas if not already
        const personaDocs = await Persona.find({ _id: { $in: batchPersona.personas } });
        personaDocs.forEach(persona => {
          io.emit('persona:created', { ...persona.toObject(), workspace: req.workspaceId });
        });
      }
    }
    res.status(201).json(batchPersona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create batch persona');
  }
};

export const getAllBatchPersonas = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    // Get all batch personas for this workspace
    const workspaceBatchPersonas = await getWorkspaceBatchPersonas(req.workspaceId);
    
    // Populate and sort
    await BatchPersona.populate(workspaceBatchPersonas, [
      { path: 'personas' },
      { path: 'createdBy' }
    ]);
    
    const sortedBatchPersonas = workspaceBatchPersonas.sort((a, b) => 
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    
    res.json(sortedBatchPersonas);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch batch personas');
  }
};

export const getBatchPersonaById = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const { id } = req.params;
    const batchPersona = await BatchPersona.findById(id).populate('personas').populate('createdBy');
    if (!batchPersona) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    
    // Workspace check first
    if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Legacy fallback
    const creator = batchPersona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    res.json(batchPersona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch batch persona');
  }
};

export const deleteBatchPersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const { id } = req.params;
    const batchPersona = await BatchPersona.findById(id).populate({ path: 'personas' }).populate('createdBy');
    if (!batchPersona) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    
    // Workspace check first
    if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const creator = batchPersona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    // Delete avatars from Cloudinary for all personas in the batch and delete persona documents
    const deletedPersonaIds: string[] = [];
    if (Array.isArray(batchPersona.personas)) {
      for (const persona of batchPersona.personas) {
        // Delete avatar from Cloudinary if exists
        const avatarUrl = typeof persona === 'object' && persona !== null && 'avatarUrl' in persona
          ? persona.avatarUrl
          : undefined;
        if (avatarUrl) {
          try {
            const matches = (avatarUrl as string).match(/\/personas\/([^\.\/]+)\./);
            if (matches && matches[1]) {
              const publicId = `personas/${matches[1]}`;
              await CloudinaryService.deleteAvatar(publicId);
            }
          } catch (err) {
            console.error('Failed to delete avatar from Cloudinary:', err);
          }
        }
        // Attempt to delete Browser-Use Agent Profile if linked
        const maybeAgentProfileId = typeof persona === 'object' && persona !== null && 'agentProfileId' in persona
          ? (persona as any).agentProfileId
          : undefined;
        if (maybeAgentProfileId) {
          try {
            await deleteAgentProfile(maybeAgentProfileId as string);
          } catch (err) {
            console.warn('deleteBatchPersona: failed to delete agent profile', maybeAgentProfileId, err);
          }
        }
        // Always delete persona document by ID
        const personaId = typeof persona === 'object' && persona !== null && '_id' in persona
          ? persona._id
          : persona;
        try {
          await Persona.findByIdAndDelete(personaId);
          deletedPersonaIds.push(personaId.toString());
        } catch (err) {
          console.error('Failed to delete persona document:', err);
        }
      }
    }
    await batchPersona.deleteOne();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:deleted', { _id: id, workspace: req.workspaceId });
      // Emit persona:deleted for each deleted persona
      deletedPersonaIds.forEach(personaId => {
        io.emit('persona:deleted', { _id: personaId, workspace: req.workspaceId });
      });
    }
    res.json({ success: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete batch persona');
  }
};

export const updateBatchPersonaName = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }
    
    const { id } = req.params;
    const { name } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'name is required.' });
    }
    
    const capitalizedName = capitalizeName(name);
    const batchPersona = await BatchPersona.findById(id).populate('createdBy');
    if (!batchPersona) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    
    // Workspace check first
    if (batchPersona.workspace && batchPersona.workspace.toString() !== req.workspaceId) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const creator = batchPersona.createdBy as any;
    const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
    if (!hasAccess) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    batchPersona.name = capitalizedName;
    await batchPersona.save();

    // Repopulate personas so client receives avatars and full data
    await batchPersona.populate('personas');

    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:updated', { ...batchPersona.toObject(), workspace: req.workspaceId });
    }

    res.json(batchPersona);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update batch persona');
  }
}; 

export const cancelBatchPersonaCreation = async (req: Request, res: Response) => {
  // Same logic as deletion but exposed via a clearer endpoint for cancelling an in-progress batch creation.
  return deleteBatchPersona(req, res);
}; 