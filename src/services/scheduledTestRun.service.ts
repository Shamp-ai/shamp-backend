import TestRun from '../models/testrun.model';
import Test from '../models/test.model';
import Project from '../models/project.model';
import Persona from '../models/persona.model';
import TestSchedule from '../models/testSchedule.model';
import { runBrowserUseTestRunCore } from '../controllers/testrun.controller';
import cron from 'node-cron';
import cronParser from 'cron-parser';
import { Server as SocketIOServer } from 'socket.io';

// Hold a reference to the Socket.IO server created in index.ts so that the
// background worker can emit real-time events.
let ioInstance: SocketIOServer | null = null;

/**
 * Initialise and start the scheduled-test-run background worker.
 * Must be called **after** the Socket.IO server has been created so we can
 * broadcast events when a scheduled run begins.
 */
export function startScheduledTestRunWorker(io?: SocketIOServer) {
  if (io) ioInstance = io;
  // Start the cron job every minute (existing logic untouched)
  cron.schedule('* * * * *', async () => {
    await processRecurringSchedules();
    await processScheduledTestRuns();
  });
  console.log('Scheduled test run worker (including recurring) started (runs every minute)');
}

// Helper to emit through the shared io instance (if available)
function emit(event: string, payload: any) {
  if (ioInstance) ioInstance.emit(event, payload);
}

// This is a simple polling worker. In production, use a job queue or scheduler.
export async function processScheduledTestRuns() {
  const now = new Date();
  // Find all pending runs whose scheduledFor time has arrived
  const pendingRuns = await TestRun.find({
    status: 'pending',
    scheduledFor: { $lte: now }
  });
  for (const run of pendingRuns) {
    try {
      // Mark as running *first* (so duplicate checks consider it active),
      // but delay the real-time "started" emit until after Browser-Use task
      // is created – this guarantees `browserUseTaskId` is present when the
      // UI subsequently calls stop/pause/resume.
      run.status = 'running';
      run.browserUseStatus = 'running';
      run.startedAt = new Date();
      await run.save();

      // Fetch related docs and launch Browser-Use task. This also writes the
      // new `browserUseTaskId` into the same TestRun row via
      // runBrowserUseTestRunCore(existingRun).
      const test = await Test.findById(run.test);
      if (!test) throw new Error('Test not found');
      const project = await Project.findById(test.project);
      if (!project) throw new Error('Project not found');
      // Decide which persona to use (explicit on run, else test default)
      let personaId = run.persona || test.persona;
      const persona = await Persona.findById(personaId);
      if (!persona) throw new Error('Persona not found');

      const updatedRun = await runBrowserUseTestRunCore({
        testId: String(run.test),
        userId: String(run.createdBy),
        personaId: personaId ? String(personaId) : undefined,
        io: ioInstance,
        existingRun: run,
      });

      // Emit real-time update *after* task creation so controls work
      try {
        emit('testRun:started', { testRun: { ...updatedRun.toObject(), personaName: persona.name } });
      } catch {/* non-fatal */}
    } catch (err) {
      run.status = 'failed';
      run.error = (err as Error).message;
      await run.save();
    }
  }
}

// Recurring schedule worker
export async function processRecurringSchedules() {
  const now = new Date();

  // Send upcoming notifications (30-minute window)
  const upcomingWindow = new Date(now.getTime() + 30 * 60 * 1000);
  const upcomingSchedules = await TestSchedule.find({ active: true, upcomingNotified: false, nextRun: { $gt: now, $lte: upcomingWindow } });
  for (const schedule of upcomingSchedules) {
    try {
      const { createScheduleRunUpcomingNotification } = await import('../utils/notifications');
      await createScheduleRunUpcomingNotification(String(schedule._id), schedule.nextRun);
    } catch(err) {
      console.error('Could not create schedule upcoming notification', err);
    }

    // Send email notification for upcoming scheduled test run
    try {
      const User = (await import('../models/user.model')).default;
      const { sendEmail } = await import('../services/resend.service');
      const TestSchedule = (await import('../models/testSchedule.model')).default;
      
      // Populate schedule with test and persona details for email
      await schedule.populate(['test', 'persona', 'createdBy']);
      const creator = schedule.createdBy as any;
      
      if (creator && creator.email) {
        const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || 'http://localhost:3000';
        const scheduleLink = `${FRONTEND_BASE_URL}/tests/${schedule.test}/schedule-run/${schedule._id}`;
        const testName = (schedule.test as any)?.name || 'Unknown Test';
        const personaName = (schedule.persona as any)?.name || 'Unknown Persona';
        const runTime = schedule.nextRun.toLocaleString();
        
        const subject = 'Scheduled test run upcoming';
        const html = `<p>Your scheduled test run for <strong>${testName}</strong> with persona <strong>${personaName}</strong> is starting in 30 minutes.</p><p>Scheduled time: ${runTime}</p><p><a href="${scheduleLink}">View schedule details</a></p>`;
        const text = `Your scheduled test run for ${testName} with persona ${personaName} is starting in 30 minutes.\nScheduled time: ${runTime}\nView details: ${scheduleLink}`;
        
        await sendEmail({ to: creator.email, subject, html, text });
      }
    } catch (emailErr) {
      console.error('Failed to send scheduled test run upcoming email:', emailErr);
    }
  }

  // Process any schedules whose nextRun is due or past
  const schedules = await TestSchedule.find({ active: true, nextRun: { $lte: now } });

  for (const schedule of schedules) {
    try {
      let nextRun = schedule.nextRun;
      // Loop to catch up on all missed runs
      while (nextRun <= now) {
        // Check for existing TestRun to avoid duplicates
        const existingRun = await TestRun.findOne({
          test: schedule.test,
          persona: schedule.persona,
          scheduledFor: nextRun,
          parentScheduleId: schedule._id,
        });
        if (!existingRun) {
          await TestRun.create({
            test: schedule.test,
            persona: schedule.persona,
            status: 'pending',
            artifacts: [],
            createdBy: schedule.createdBy,
            scheduledFor: nextRun,
            parentScheduleId: schedule._id,
            workspace: schedule.workspace ?? undefined,
          });
        }
        // Calculate next run
        const interval = cronParser.parse(schedule.recurrenceRule, { currentDate: nextRun });
        nextRun = interval.next().toDate();
      }
      schedule.nextRun = nextRun;
      schedule.upcomingNotified = false;
      await schedule.save();
    } catch (err) {
      // Log error but continue with other schedules
      console.error(`Failed to process schedule ${schedule._id}:`, err);
    }
  }
}

// To use: startScheduledTestRunWorker(io) is invoked from index.ts after the
// Socket.IO server is created. 