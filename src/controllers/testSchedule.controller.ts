import { Request, Response } from "express";
import TestSchedule from '../models/testSchedule.model';
import Test from '../models/test.model';
import Persona from '../models/persona.model';
import cronParser from 'cron-parser';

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