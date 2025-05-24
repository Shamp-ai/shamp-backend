import TestRun from '../models/testrun.model';
import Test from '../models/test.model';
import Project from '../models/project.model';
import Persona from '../models/persona.model';
import { runTestStreamCore } from '../controllers/test.controller';
import cron from 'node-cron';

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
      const persona = await Persona.findById(test.persona);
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

// Start the background worker using node-cron (every minute)
export function startScheduledTestRunWorker() {
  cron.schedule('* * * * *', async () => {
    await processScheduledTestRuns();
  });
  console.log('Scheduled test run worker started (runs every minute)');
}

// To use: import and call processScheduledTestRuns() on an interval in your app entry point or a worker process. 