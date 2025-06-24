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
  getAdminGroupSchedules,
  getTrashedSchedules,
  moveScheduleToTrash,
  restoreScheduleFromTrash
} from '../controllers/testSchedule.controller';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

// List all schedules for admin group
router.get('/', requireAuth, getAdminGroupSchedules);

// One-off scheduled test runs
router.post('/schedule', requireAuth, scheduleTestRun);
router.patch('/schedule/:id', requireAuth, updateScheduledTestRun);
router.delete('/schedule/:id', requireAuth, deleteScheduledTestRun);

// Recurring schedules
router.post('/recurring', requireAuth, createRecurringSchedule);
router.patch('/recurring/:id', requireAuth, updateRecurringSchedule);
router.delete('/recurring/:id', requireAuth, deleteRecurringSchedule);
router.get('/recurring', requireAuth, getRecurringSchedules);

// Cancel a scheduled test run
router.patch('/schedule/:id/cancel', requireAuth, cancelScheduledTestRun);
// Cancel a recurring schedule
router.patch('/recurring/:id/cancel', requireAuth, cancelRecurringSchedule);

// Trash & restore
router.patch('/:id/trash', requireAuth, moveScheduleToTrash);
router.patch('/:id/restore', requireAuth, restoreScheduleFromTrash);

// Trashed schedules list
router.get('/trashed', requireAuth, getTrashedSchedules);

export default router; 