import TestRun from '../models/testrun.model';
import Test from '../models/test.model';
import Project from '../models/project.model';
import Persona from '../models/persona.model';
import TestSchedule from '../models/testSchedule.model';
import { runTestStreamCore } from '../controllers/test.controller';
import cron from 'node-cron';
import cronParser from 'cron-parser';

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
      // Mark as running
      run.status = 'running';
      run.startedAt = new Date();
      await run.save();
      // Fetch test, project, persona
      const test = await Test.findById(run.test);
      if (!test) throw new Error('Test not found');
      const project = await Project.findById(test.project);
      if (!project) throw new Error('Project not found');
      // Prefer persona from run, fallback to test
      let personaId = run.persona || test.persona;
      const persona = await Persona.findById(personaId);
      if (!persona) throw new Error('Persona not found');
      // Run the test (no SSE streaming, just backend logic)
      await runTestStreamCore({
        testRun: run,
        test,
        project,
        persona,
        onStreamChunk: async () => {} // No-op for scheduled runs
      });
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
          });
        }
        // Calculate next run
        const interval = cronParser.parse(schedule.recurrenceRule, { currentDate: nextRun });
        nextRun = interval.next().toDate();
      }
      schedule.nextRun = nextRun;
      await schedule.save();
    } catch (err) {
      // Log error but continue with other schedules
      console.error(`Failed to process schedule ${schedule._id}:`, err);
    }
  }
}

// Start the background worker using node-cron (every minute)
export function startScheduledTestRunWorker() {
  cron.schedule('* * * * *', async () => {
    await processRecurringSchedules();
    await processScheduledTestRuns();
  });
  console.log('Scheduled test run worker (including recurring) started (runs every minute)');
}

// To use: import and call processScheduledTestRuns() on an interval in your app entry point or a worker process. 