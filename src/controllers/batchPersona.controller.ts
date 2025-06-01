import { Request, Response } from 'express';
import { generateBatchPersona } from '../services/batchPersona.service';
import mongoose from 'mongoose';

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