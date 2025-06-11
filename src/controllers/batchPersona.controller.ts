import { Request, Response } from 'express';
import { generateBatchPersona } from '../services/batchPersona.service';
import { capitalizeName } from "../utils/validation";
import mongoose from 'mongoose';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';
import { CloudinaryService } from '../services/cloudinary.service';
import Persona from '../models/persona.model';

export const createBatchPersona = async (req: Request, res: Response) => {
  try {
    const { count, name, description, targetAudience, diversity, requiredFields, additionalContext } = req.body;
    const capitalizedName = capitalizeName(name);
    if (!count || !capitalizedName || !description) {
      return res.status(400).json({ error: 'count, name, and description are required.' });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    const batchPersona = await generateBatchPersona({
      count,
      name: capitalizedName,
      description,
      targetAudience,
      diversity,
      requiredFields,
      additionalContext,
      createdBy: new mongoose.Types.ObjectId(req.user._id),
    });
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:created', batchPersona);
      // Emit persona:created for each persona in the batch
      if (Array.isArray(batchPersona.personas)) {
        // Populate personas if not already
        const personaDocs = await Persona.find({ _id: { $in: batchPersona.personas } });
        personaDocs.forEach(persona => {
          io.emit('persona:created', persona);
        });
      }
    }
    res.status(201).json(batchPersona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getAllBatchPersonas = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const allBatchPersonas = await BatchPersona.find()
      .sort({ createdAt: -1 })
      .populate('personas')
      .populate('createdBy');
    // Filter by admin group access
    const accessibleBatchPersonas = [];
    for (const batch of allBatchPersonas) {
      const creator = batch.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          accessibleBatchPersonas.push(batch);
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          accessibleBatchPersonas.push(batch);
        }
      }
    }
    res.json(accessibleBatchPersonas);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const getBatchPersonaById = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const { id } = req.params;
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const batchPersona = await BatchPersona.findById(id).populate('personas').populate('createdBy');
    if (!batchPersona) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    const creator = batchPersona.createdBy as any;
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
    res.json(batchPersona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const deleteBatchPersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const { id } = req.params;
    const batchPersona = await BatchPersona.findById(id).populate({ path: 'personas' }).populate('createdBy');
    if (!batchPersona) {
      return res.status(404).json({ error: 'BatchPersona not found' });
    }
    const creator = batchPersona.createdBy as any;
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
      io.emit('batchPersona:deleted', { _id: id });
      // Emit persona:deleted for each deleted persona
      deletedPersonaIds.forEach(personaId => {
        io.emit('persona:deleted', { _id: personaId });
      });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const updateBatchPersonaName = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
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
    const creator = batchPersona.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) return res.status(401).json({ error: 'User not found' });
    if (!requestingUser.invitedBy) {
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }

    batchPersona.name = capitalizedName;
    await batchPersona.save();

    // Repopulate personas so client receives avatars and full data
    await batchPersona.populate('personas');

    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:updated', batchPersona);
    }

    res.json(batchPersona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 