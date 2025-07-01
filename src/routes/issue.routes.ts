import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { getAllIssues, deleteIssue } from '../controllers/issue.controller';

const router = Router();

// GET /api/issues - list all issues for the admin group
router.get('/', requireAuth, getAllIssues);

// DELETE /api/issues/:id
router.delete('/:id', requireAuth, deleteIssue);

export default router; 