import { Request, Response } from 'express';
import BatchTest from '../models/batchTest.model';
import Project from '../models/project.model';
import BatchPersona from '../models/batchPersona.model';
import User from '../models/user.model';

export const createBatchTest = async (req: Request, res: Response) => {
  try {
    const { name, description, project, batchPersona } = req.body;
    if (!name || !description || !project || !batchPersona) {
      return res.status(400).json({ error: 'name, description, project, and batchPersona are required.' });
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
    // Create BatchTest
    const batchTest = await BatchTest.create({
      name,
      description,
      project,
      batchPersona,
      testRuns: [],
      createdBy: req.user._id,
    });
    res.status(201).json(batchTest);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 