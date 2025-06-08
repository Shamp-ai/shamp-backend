import { Request, Response } from 'express';
import { generateBatchPersona } from '../services/batchPersona.service';
import mongoose from 'mongoose';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';
import NodeCache from 'node-cache';
import { CloudinaryService } from '../services/cloudinary.service';
import Persona from '../models/persona.model';

const cache = new NodeCache({ stdTTL: 600 }); // 10 minutes TTL

export const createBatchPersona = async (req: Request, res: Response) => {
  try {
    const { count, name, description, targetAudience, diversity, requiredFields, additionalContext } = req.body;
    if (!count || !name || !description) {
      return res.status(400).json({ error: 'count, name, and description are required.' });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    // Invalidate cache for this admin group
    const requestingUser = await User.findById(req.user._id);
    if (requestingUser) {
      const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
      cache.del(`batchPersonas:${adminId}`);
    }
    const batchPersona = await generateBatchPersona({
      count,
      name,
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
    // Determine admin group id for cache key
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const cacheKey = `batchPersonas:${adminId}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }
    const allBatchPersonas = await BatchPersona.find().populate('personas').populate('createdBy');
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
    cache.set(cacheKey, accessibleBatchPersonas);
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
    // Determine admin group id for cache key
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    const cacheKey = `batchPersona:${adminId}:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json(cached);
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
    cache.set(cacheKey, batchPersona);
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
        } catch (err) {
          console.error('Failed to delete persona document:', err);
        }
      }
    }
    // Invalidate cache for this admin group and this batch persona
    cache.del(`batchPersonas:${owningAdminId}`);
    cache.del(`batchPersona:${owningAdminId}:${id}`);
    await batchPersona.deleteOne();
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('batchPersona:deleted', { _id: id });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 