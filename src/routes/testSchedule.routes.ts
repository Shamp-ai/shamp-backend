import express from 'express';
import {
  createRecurringSchedule,
  updateRecurringSchedule,
  deleteRecurringSchedule,
  getRecurringSchedules,
  scheduleTestRun,
  updateScheduledTestRun,
  deleteScheduledTestRun,
  cancelScheduledTestRun,
  cancelRecurringSchedule,
  getWorkspaceSchedules,
  getTrashedSchedules,
  moveScheduleToTrash,
  restoreScheduleFromTrash,
  emptyTestScheduleTrash
} from '../controllers/testSchedule.controller';
import { requireWorkspaceAuth } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';
import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

const oneOffScheduleSchema = z.object({
  testId: z.string().regex(objectIdRegex),
  personaId: z.string().regex(objectIdRegex),
  scheduledFor: z.string().datetime(),
});

const recurringSchema = z.object({
  testId: z.string().regex(objectIdRegex),
  personaId: z.string().regex(objectIdRegex),
  recurrenceRule: z.string().min(1),
  anchorDate: z.string().datetime().optional(),
});

const recurringUpdateSchema = z.object({
  recurrenceRule: z.string().min(1).optional(),
  active: z.boolean().optional(),
  anchorDate: z.string().datetime().optional(),
});

const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

const router = express.Router();

// List all schedules for workspace (requires workspace context)
router.get('/', requireWorkspaceAuth, getWorkspaceSchedules);

// Trashed schedules list (requires workspace context)
router.get('/trashed', requireWorkspaceAuth, getTrashedSchedules);

// Empty trash - permanently delete all trashed test schedules (requires workspace context)
router.delete('/trash/empty', requireWorkspaceAuth, emptyTestScheduleTrash);

// One-off scheduled test runs (require workspace context)
router.post('/schedule', requireWorkspaceAuth, validateBody(oneOffScheduleSchema), scheduleTestRun);
router.patch('/schedule/:id', requireWorkspaceAuth, validateParams(idParamSchema), validateBody(oneOffScheduleSchema.partial(),), updateScheduledTestRun);
router.delete('/schedule/:id', requireWorkspaceAuth, validateParams(idParamSchema), deleteScheduledTestRun);

// Recurring schedules (require workspace context)
router.post('/recurring', requireWorkspaceAuth, validateBody(recurringSchema), createRecurringSchedule);
router.patch('/recurring/:id', requireWorkspaceAuth, validateParams(idParamSchema), validateBody(recurringUpdateSchema), updateRecurringSchedule);
router.delete('/recurring/:id', requireWorkspaceAuth, validateParams(idParamSchema), deleteRecurringSchedule);
router.get('/recurring', requireWorkspaceAuth, getRecurringSchedules);

// Cancel a scheduled test run (requires workspace context)
router.patch('/schedule/:id/cancel', requireWorkspaceAuth, validateParams(idParamSchema), cancelScheduledTestRun);
// Cancel a recurring schedule (requires workspace context)
router.patch('/recurring/:id/cancel', requireWorkspaceAuth, validateParams(idParamSchema), cancelRecurringSchedule);

// Trash & restore (require workspace context)
router.patch('/:id/trash', requireWorkspaceAuth, validateParams(idParamSchema), moveScheduleToTrash);
router.patch('/:id/restore', requireWorkspaceAuth, validateParams(idParamSchema), restoreScheduleFromTrash);

export default router; 