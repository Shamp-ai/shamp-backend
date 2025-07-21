import { Router } from 'express';
import { requireWorkspaceAuth } from '../middleware/auth';
import { validateParams } from '../middleware/validate';
import { z } from 'zod';
import { getAllIssues, deleteIssue, markIssueResolved, markIssueUnresolved } from '../controllers/issue.controller';

const router = Router();

const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

// GET /api/issues - list all issues for the workspace
router.get('/', requireWorkspaceAuth, getAllIssues);

// DELETE /api/issues/:id
router.delete('/:id', requireWorkspaceAuth, validateParams(idParamSchema), deleteIssue);

router.put('/:id/resolve', requireWorkspaceAuth, validateParams(idParamSchema), markIssueResolved);
router.put('/:id/unresolve', requireWorkspaceAuth, validateParams(idParamSchema), markIssueUnresolved);

export default router; 