import { Request, Response } from 'express';
import RunIssues from '../models/issue.model';
import User from '../models/user.model';
import { Server as Socket } from 'socket.io';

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

    // Fetch all RunIssues with linked Test & Persona (for names) and createdBy for admin filtering
    const issues = await RunIssues.find()
      .populate({ path: 'test', select: 'createdBy name' })
      .populate({ path: 'persona', select: 'name avatarUrl' })
      .lean();

    const filtered = issues.filter((iss: any) => {
      if (!iss.test || !(iss.test as any).createdBy) return false;
      const creator: any = (iss.test as any).createdBy;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return owningAdminId === adminId;
    });

    // Map to response shape
    const result = filtered.map((iss: any) => ({
      _id: iss._id,
      testRunId: iss.testRun?.toString(),
      testName: iss.testName || (iss.test && (iss.test as any).name) || '',
      personaName: iss.personaName || (iss.persona && (iss.persona as any).name) || '',
      personaAvatarUrl: iss.persona && (iss.persona as any).avatarUrl ? (iss.persona as any).avatarUrl : undefined,
      uiIssues: iss.uiIssues || [],
      accessibilityIssues: iss.accessibilityIssues || [],
      copyIssues: iss.copyIssues || [],
      interactionIssues: iss.interactionIssues || [],
      contextConfusion: iss.contextConfusion || [],
      resolved: iss.resolved || false,
      createdAt: iss.createdAt,
    }));

    // Sort newest first
    result.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// DELETE /api/issues/:id - delete a single issue document (admin-group scoped)
export const deleteIssue = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id param is required' });

    const issue = await RunIssues.findById(id).populate({ path: 'test', select: 'createdBy invitedBy' });
    if (!issue) return res.status(404).json({ error: 'Issue not found' });

    // Determine admin group of the requesting user
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Determine admin group that owns the issue (via test.createdBy)
    const testCreator: any = (issue.test as any)?.createdBy;
    const owningAdminId = testCreator?.invitedBy ? testCreator.invitedBy.toString() : testCreator?._id?.toString();

    if (!owningAdminId || owningAdminId !== adminId) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    await issue.deleteOne();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('issue:deleted', { _id: id });
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Helper to fetch issue and verify admin group ownership
async function fetchIssueIfAuthorized(req: Request, res: Response) {
  const { id } = req.params;
  if (!id) {
    res.status(400).json({ error: 'id param is required' });
    return null;
  }
  const issue = await RunIssues.findById(id).populate({ path: 'test', select: 'createdBy invitedBy' });
  if (!issue) {
    res.status(404).json({ error: 'Issue not found' });
    return null;
  }
  const requestingUser = await User.findById(req.user!._id);
  if (!requestingUser) {
    res.status(401).json({ error: 'User not found' });
    return null;
  }
  const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
  const testCreator: any = (issue.test as any)?.createdBy;
  const owningAdminId = testCreator?.invitedBy ? testCreator.invitedBy.toString() : testCreator?._id?.toString();
  if (!owningAdminId || owningAdminId !== adminId) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  return issue;
}

// PUT /api/issues/:id/resolve
export const markIssueResolved = async (req: Request, res: Response) => {
  try {
    const issue = await fetchIssueIfAuthorized(req, res);
    if (!issue) return;
    if (!issue.resolved) {
      issue.resolved = true;
      await issue.save();
    }
    const io: Socket | undefined = req.app.get('io');
    if (io) io.emit('issue:updated', issue);
    res.json({ success: true, resolved: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// PUT /api/issues/:id/unresolve
export const markIssueUnresolved = async (req: Request, res: Response) => {
  try {
    const issue = await fetchIssueIfAuthorized(req, res);
    if (!issue) return;
    if (issue.resolved) {
      issue.resolved = false;
      await issue.save();
    }
    const io: Socket | undefined = req.app.get('io');
    if (io) io.emit('issue:updated', issue);
    res.json({ success: true, resolved: false });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 