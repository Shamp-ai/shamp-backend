import { Request, Response } from 'express';
import RunIssues from '../models/issue.model';
import { checkWorkspaceAccess, getWorkspaceTests } from '../utils/permissions';
import { handleUnexpectedError } from '../utils/errors';

// Helper to convert any ObjectId-like to string
const toStr = (id: any) => (typeof id === 'string' ? id : id?.toString());

// GET /api/issues - list all issues for the caller's workspace
export const getAllIssues = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Legacy support: fetch tests for docs without workspace field
    const workspaceTests = await getWorkspaceTests(req.workspaceId);
    const testIds = workspaceTests.map(t => t._id);

    // Fetch issues belonging to this workspace (new docs) OR legacy docs whose test is in workspace
    const issues = await RunIssues.find({
      $or: [
        { workspace: req.workspaceId },
        { workspace: { $exists: false }, test: { $in: testIds } },
      ],
    })
      .populate({ path: 'test', select: 'name' })
      .populate({ path: 'persona', select: 'name avatarUrl' })
      .lean();

    // Map to response shape
    const result = issues.map((iss: any) => ({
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
    handleUnexpectedError(res, err, 'Failed to fetch issues');
  }
};

// DELETE /api/issues/:id - delete a single issue document (workspace scoped)
export const deleteIssue = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id param is required' });

    const issue = await RunIssues.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!issue) return res.status(404).json({ error: 'Issue not found' });

    // First, if issue has workspace field, enforce it directly
    if (issue.workspace) {
      if (toStr(issue.workspace) !== req.workspaceId) {
        res.status(403).json({ error: 'Forbidden' });
        return null;
      }
    } else {
      // Legacy doc: fallback to test creator workspace membership check
      const testCreator: any = (issue.test as any)?.createdBy;
      if (!testCreator) {
        res.status(500).json({ error: 'Issue test creator not found' });
        return null;
      }
      const hasAccess = await checkWorkspaceAccess(testCreator._id.toString(), req.workspaceId);
      if (!hasAccess) {
        res.status(403).json({ error: 'Forbidden' });
        return null;
      }
    }

    await issue.deleteOne();

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('issue:deleted', { _id: id, workspace: req.workspaceId });
    }

    res.json({ success: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete issue');
  }
};

// Helper to fetch issue and verify workspace ownership
async function fetchIssueIfAuthorized(req: Request, res: Response) {
  const { id } = req.params;
  if (!id) {
    res.status(400).json({ error: 'id param is required' });
    return null;
  }
  
  if (!req.user || !req.workspaceId) {
    res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    return null;
  }
  
  const issue = await RunIssues.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
  if (!issue) {
    res.status(404).json({ error: 'Issue not found' });
    return null;
  }
  
  // First, if issue has workspace field, enforce it directly
  if (issue.workspace) {
    if (toStr(issue.workspace) !== req.workspaceId) {
      res.status(403).json({ error: 'Forbidden' });
      return null;
    }
  } else {
    // Legacy doc: fallback to test creator workspace membership check
    const testCreator: any = (issue.test as any)?.createdBy;
    if (!testCreator) {
      res.status(500).json({ error: 'Issue test creator not found' });
      return null;
    }
    const hasAccess = await checkWorkspaceAccess(testCreator._id.toString(), req.workspaceId);
    if (!hasAccess) {
      res.status(403).json({ error: 'Forbidden' });
      return null;
    }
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
    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.emit('issue:updated', { ...(issue.toObject ? issue.toObject() : issue), workspace: req.workspaceId });
    }
    res.json({ success: true, resolved: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to mark issue as resolved');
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
    // Emit socket event
    const io2 = req.app.get('io');
    if (io2) {
      io2.emit('issue:updated', { ...(issue.toObject ? issue.toObject() : issue), workspace: req.workspaceId });
    }
    res.json({ success: true, resolved: false });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to mark issue as unresolved');
  }
}; 