import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { getAllIssues } from '../controllers/issue.controller';

const router = Router();

// GET /api/issues - list all issues for the admin group
router.get('/', requireAuth, getAllIssues);

export default router; 