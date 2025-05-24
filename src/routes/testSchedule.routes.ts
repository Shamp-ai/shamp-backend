import express from 'express';
import {
  createRecurringSchedule,
  updateRecurringSchedule,
  deleteRecurringSchedule,
  getRecurringSchedules,
  scheduleTestRun,
  updateScheduledTestRun,
  deleteScheduledTestRun
} from '../controllers/testSchedule.controller';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

// One-off scheduled test runs
router.post('/schedule', requireAuth, scheduleTestRun);
router.patch('/schedule/:id', requireAuth, updateScheduledTestRun);
router.delete('/schedule/:id', requireAuth, deleteScheduledTestRun);

// Recurring schedules
router.post('/recurring', requireAuth, createRecurringSchedule);
router.patch('/recurring/:id', requireAuth, updateRecurringSchedule);
router.delete('/recurring/:id', requireAuth, deleteRecurringSchedule);
router.get('/recurring', requireAuth, getRecurringSchedules);

export default router; 