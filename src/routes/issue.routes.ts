import { Router } from 'express';
import { requireWorkspaceAuth } from '../middleware/auth';
import { getAllIssues, deleteIssue, markIssueResolved, markIssueUnresolved } from '../controllers/issue.controller';

const router = Router();

// GET /api/issues - list all issues for the workspace
router.get('/', requireWorkspaceAuth, getAllIssues);

// DELETE /api/issues/:id
router.delete('/:id', requireWorkspaceAuth, deleteIssue);

router.put('/:id/resolve', requireWorkspaceAuth, markIssueResolved);
router.put('/:id/unresolve', requireWorkspaceAuth, markIssueUnresolved);

export default router; 