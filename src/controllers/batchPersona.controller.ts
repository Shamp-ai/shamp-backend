import { Request, Response } from 'express';
import { generateBatchPersona } from '../services/batchPersona.service';
import mongoose from 'mongoose';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';

export const createBatchPersona = async (req: Request, res: Response) => {
  try {
    const { count, name, description, targetAudience, diversity, requiredFields, additionalContext } = req.body;
    if (!count || !name || !description) {
      return res.status(400).json({ error: 'count, name, and description are required.' });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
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
    await batchPersona.deleteOne();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 