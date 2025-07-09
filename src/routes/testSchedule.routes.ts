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

const router = express.Router();

// List all schedules for workspace (requires workspace context)
router.get('/', requireWorkspaceAuth, getWorkspaceSchedules);

// Trashed schedules list (requires workspace context)
router.get('/trashed', requireWorkspaceAuth, getTrashedSchedules);

// Empty trash - permanently delete all trashed test schedules (requires workspace context)
router.delete('/trash/empty', requireWorkspaceAuth, emptyTestScheduleTrash);

// One-off scheduled test runs (require workspace context)
router.post('/schedule', requireWorkspaceAuth, scheduleTestRun);
router.patch('/schedule/:id', requireWorkspaceAuth, updateScheduledTestRun);
router.delete('/schedule/:id', requireWorkspaceAuth, deleteScheduledTestRun);

// Recurring schedules (require workspace context)
router.post('/recurring', requireWorkspaceAuth, createRecurringSchedule);
router.patch('/recurring/:id', requireWorkspaceAuth, updateRecurringSchedule);
router.delete('/recurring/:id', requireWorkspaceAuth, deleteRecurringSchedule);
router.get('/recurring', requireWorkspaceAuth, getRecurringSchedules);

// Cancel a scheduled test run (requires workspace context)
router.patch('/schedule/:id/cancel', requireWorkspaceAuth, cancelScheduledTestRun);
// Cancel a recurring schedule (requires workspace context)
router.patch('/recurring/:id/cancel', requireWorkspaceAuth, cancelRecurringSchedule);

// Trash & restore (require workspace context)
router.patch('/:id/trash', requireWorkspaceAuth, moveScheduleToTrash);
router.patch('/:id/restore', requireWorkspaceAuth, restoreScheduleFromTrash);

export default router; 