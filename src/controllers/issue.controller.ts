import { Request, Response } from 'express';
import RunIssues from '../models/issue.model';
import User from '../models/user.model';

// GET /api/issues - list all issues for the caller's admin group
export const getAllIssues = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    // Determine admin group id for the requesting user
    const requestingUser = await User.findById(req.user._id).lean();
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch all RunIssues with their linked Test (to access createdBy)
    const issues = await RunIssues.find().populate({ path: 'test', select: 'createdBy' }).lean();

    const filtered = issues.filter((iss: any) => {
      if (!iss.test || !(iss.test as any).createdBy) return false;
      const creator: any = (iss.test as any).createdBy;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return owningAdminId === adminId;
    });

    // Map to response shape
    const result = filtered.map((iss: any) => ({
      testRunId: iss.testRun?.toString(),
      testName: iss.testName || '',
      personaName: iss.personaName || '',
      uiIssues: iss.uiIssues || [],
      accessibilityIssues: iss.accessibilityIssues || [],
      copyIssues: iss.copyIssues || [],
      interactionIssues: iss.interactionIssues || [],
      contextConfusion: iss.contextConfusion || [],
      createdAt: iss.createdAt,
    }));

    // Sort newest first
    result.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 