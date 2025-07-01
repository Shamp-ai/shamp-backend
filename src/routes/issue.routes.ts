import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { getAllIssues, deleteIssue, markIssueResolved, markIssueUnresolved } from '../controllers/issue.controller';

const router = Router();

// GET /api/issues - list all issues for the admin group
router.get('/', requireAuth, getAllIssues);

// DELETE /api/issues/:id
router.delete('/:id', requireAuth, deleteIssue);

router.put('/:id/resolve', requireAuth, markIssueResolved);
router.put('/:id/unresolve', requireAuth, markIssueUnresolved);

export default router; 