import { Request, Response } from "express";
import TestSchedule from '../models/testSchedule.model';
import Test from '../models/test.model';
import Persona from '../models/persona.model';
import cronParser from 'cron-parser';
import TestRun from '../models/testrun.model';

// Create a recurring schedule
export const createRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { testId, personaId, recurrenceRule } = req.body;
    if (!testId || !personaId || !recurrenceRule) {
      return res.status(400).json({ error: "testId, personaId, and recurrenceRule are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Validate cron rule
    try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
    // Validate test and persona
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const persona = await Persona.findById(personaId);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    // Calculate next run
    const interval = cronParser.parse(recurrenceRule);
    const nextRun = interval.next().toDate();
    const schedule = await TestSchedule.create({
      test: testId,
      persona: personaId,
      recurrenceRule,
      nextRun,
      active: true,
      createdBy: req.user._id,
    });
    res.status(201).json(schedule);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a recurring schedule
export const updateRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { recurrenceRule, active } = req.body;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    if (recurrenceRule) {
      try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
      schedule.recurrenceRule = recurrenceRule;
      // Recalculate next run
      const interval = cronParser.parse(recurrenceRule);
      schedule.nextRun = interval.next().toDate();
    }
    if (typeof active === 'boolean') schedule.active = active;
    await schedule.save();
    res.json(schedule);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a recurring schedule
export const deleteRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await TestSchedule.findByIdAndDelete(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// List all recurring schedules (optionally filter by test or user)
export const getRecurringSchedules = async (req: Request, res: Response) => {
  try {
    const { testId, createdBy } = req.query;
    const filter: any = {};
    if (testId) filter.test = testId;
    if (createdBy) filter.createdBy = createdBy;
    const schedules = await TestSchedule.find(filter).populate('test persona');
    res.json(schedules);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Create a one-off scheduled test run
export const scheduleTestRun = async (req: Request, res: Response) => {
  try {
    const { testId, personaId, scheduledFor } = req.body;
    if (!testId || !personaId || !scheduledFor) {
      return res.status(400).json({ error: "testId, personaId, and scheduledFor are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Optionally validate test and persona exist
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const persona = await Persona.findById(personaId);
    if (!persona) return res.status(404).json({ error: "Persona not found" });

    const testRun = await TestRun.create({
      test: testId,
      persona: personaId,
      status: "pending",
      artifacts: [],
      createdBy: req.user._id,
      scheduledFor: new Date(scheduledFor),
      startedAt: null,
    });
    res.status(201).json(testRun);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a scheduled test run
export const updateScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const update = req.body;
    const testRun = await TestRun.findByIdAndUpdate(id, update, { new: true });
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    res.json(testRun);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete/cancel a scheduled test run
export const deleteScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findByIdAndDelete(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Cancel a scheduled test run (pending)
export const cancelScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    if (testRun.status !== 'pending') {
      return res.status(400).json({ error: "Only pending scheduled test runs can be cancelled" });
    }
    testRun.status = 'cancelled';
    testRun.finishedAt = new Date();
    await testRun.save();
    res.json({ success: true, testRun });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Cancel a recurring schedule (set active to false)
export const cancelRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Recurring schedule not found" });
    if (!schedule.active) {
      return res.status(400).json({ error: "Recurring schedule is already inactive" });
    }
    schedule.active = false;
    await schedule.save();
    res.json({ success: true, schedule });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 