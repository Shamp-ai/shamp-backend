import TestRun from '../models/testrun.model';
import Test from '../models/test.model';
import Project from '../models/project.model';
import Persona from '../models/persona.model';
import { startTestStream } from '../controllers/test.controller';
import { Request, Response } from 'express';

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
      // Prepare a mock request/response for startTestStream
      // In production, refactor startTestStream logic into a reusable function
      const req = {
        user: { _id: run.createdBy },
        body: { testId: run.test.toString() }
      } as unknown as Request;
      const res = {
        setHeader: () => {},
        flushHeaders: () => {},
        write: () => {},
        end: () => {},
        status: () => ({ json: () => {} }),
        json: () => {}
      } as unknown as Response;
      // Start the test run (no SSE streaming, just backend logic)
      await startTestStream(req, res);
    } catch (err) {
      run.status = 'failed';
      run.error = (err as Error).message;
      await run.save();
    }
  }
}

// To use: import and call processScheduledTestRuns() on an interval in your app entry point or a worker process. 