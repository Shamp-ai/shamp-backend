import { Request, Response } from "express";
import mongoose from 'mongoose';
import TestSchedule from '../models/testSchedule.model';
import Test from '../models/test.model';
import Persona from '../models/persona.model';
import cronParser from 'cron-parser';
import TestRun from '../models/testrun.model';
import { 
  checkWorkspaceAccess,
  getWorkspaceTests,
  checkTestScheduleWorkspaceAccess
} from "../utils/permissions";
import { checkPermission } from '../services/autumn.service';
import { handleUnexpectedError } from '../utils/errors';

// Create a recurring schedule
export const createRecurringSchedule = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // ----- Billing: feature-flag check for recurring schedules (boolean) -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'recurring_scheduled_runs', // boolean feature – no balance deduction
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Recurring schedules feature not available on current plan', code: perm.code });
      }
    } catch (billErr: any) {
      console.error('Billing check failed (createRecurringSchedule):', billErr);
      return handleUnexpectedError(res, billErr, 'Billing check failed');
    }
    
    const { testId, personaId, recurrenceRule, anchorDate } = req.body as { testId: string; personaId: string; recurrenceRule: string; anchorDate?: string };
    if (!testId || !personaId || !recurrenceRule) {
      return res.status(400).json({ error: "testId, personaId, and recurrenceRule are required." });
    }
    
    const allowed = await checkTestScheduleWorkspaceAccess(testId, req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    // Validate cron rule
    try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
    
    // Validate test and persona
    const test = await Test.findById(testId);
    if (!test) return res.status(404).json({ error: "Test not found" });
    const persona = await Persona.findById(personaId);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    
    // Calculate next run in UTC to match how we build the cron rule
    const interval = cronParser.parse(recurrenceRule, { tz: 'UTC' as any });
    // Determine anchorDate: if client supplied one use it; otherwise first interval occurrence
    const firstOccur = interval.next().toDate();
    const anchorDt = anchorDate ? new Date(anchorDate) : firstOccur;
    const nextRun = firstOccur;
    const schedule = await TestSchedule.create({
      test: new mongoose.Types.ObjectId(testId),
      persona: new mongoose.Types.ObjectId(personaId),
      recurrenceRule,
      nextRun,
      anchorDate: anchorDt,
      active: true,
      createdBy: new mongoose.Types.ObjectId(req.user._id),
      workspace: req.workspaceId ? new mongoose.Types.ObjectId(req.workspaceId) : undefined,
    });

    // --- Real-time updates ---
    const io = req.app.get('io');

    // Ensure persona is included in test.personas
    if (!test.personas.some((p:any)=>p.toString()===personaId)) {
      test.personas.push(new mongoose.Types.ObjectId(personaId));
      await test.save();
      if (io) io.emit('test:updated', test);
    }

    // Build friendly payload
    const friendlyCron = (rule: string): string => {
      const parts = rule.trim().split(/\s+/);
      if (parts.length !== 5) return rule;
      const [minStr, hrStr, domStr, , dowStr] = parts;
      const min = parseInt(minStr, 10);
      const hr = parseInt(hrStr, 10);
      const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
      const ordinal = (n:number)=>{const s=["th","st","nd","rd"],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0]);};
      if(domStr==='*' && dowStr==='*') return `Daily at ${time}`;
      if(domStr==='*' && dowStr!=='*'){
        const dayNames=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
        const dow=parseInt(dowStr,10);
        return `Weekly on ${dayNames[dow]??'Day '+dow} at ${time}`;
      }
      if(domStr!=='*' && dowStr==='*'){
        const dom=parseInt(domStr,10);
        return `Monthly on the ${ordinal(dom)} at ${time}`;
      }
      return rule;
    };

    const payload = {
      _id: (schedule as any)._id.toString(),
      testId: (test as any)._id.toString(),
      testName: test.name,
      testDescription: test.description,
      projectName: (test.project && typeof test.project==='object' && 'name' in test.project) ? (test.project as any).name : undefined,
      personaName: persona.name,
      nextRun,
      anchorDate: anchorDt,
      recurrenceRule: friendlyCron(recurrenceRule),
      createdBy: req.user._id.toString(),
    };

    if (io) {
      io.emit('schedule:created', payload);
    }
    res.status(201).json(payload);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to create recurring schedule');
  }
};

// Update a recurring schedule
export const updateRecurringSchedule = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const { recurrenceRule, active, anchorDate } = req.body as { recurrenceRule?: string; active?: boolean; anchorDate?: string };
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(schedule.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (recurrenceRule) {
      try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
      schedule.recurrenceRule = recurrenceRule;
      // Recalculate next run in UTC
      const interval = cronParser.parse(recurrenceRule, { tz: 'UTC' as any });
      const nextRun = interval.next().toDate();
      schedule.nextRun = nextRun;
      // Preserve the user's originally intended anchor date/time for editing
      if (anchorDate) schedule.anchorDate = new Date(anchorDate);
    }
    if (typeof active === 'boolean') schedule.active = active;
    await schedule.save();

    // Build friendly payload similar to getWorkspaceSchedules
    const populated = await TestSchedule.findById(schedule._id)
      .populate({ path: 'test', select: 'name description project', populate: { path: 'project', select: 'name' } })
      .populate({ path: 'persona', select: 'name' });

    const friendlyCron = (rule: string | undefined): string | undefined => {
      if (!rule) return undefined;
      const parts = rule.trim().split(/\s+/);
      if (parts.length !== 5) return rule;
      const [minStr, hrStr, domStr, , dowStr] = parts;
      const min = parseInt(minStr, 10);
      const hr = parseInt(hrStr, 10);
      const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
      const ordinal = (n:number)=>{const s=["th","st","nd","rd"],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0]);};
      if(domStr==='*' && dowStr==='*') return `Daily at ${time}`;
      if(domStr==='*' && dowStr!=='*'){const dayNames=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];const dow=parseInt(dowStr,10);return `Weekly on ${dayNames[dow]??'Day '+dow} at ${time}`;}
      if(domStr!=='*' && dowStr==='*'){const dom=parseInt(domStr,10);return `Monthly on the ${ordinal(dom)} at ${time}`;}
      return rule;
    };

    let payload:any = populated?.toObject();
    if(populated){
      const t:any = populated.test;
      payload = {
        _id: (populated as any)._id.toString(),
        testId: t?._id?.toString(),
        testName: t?.name,
        testDescription: t?.description,
        projectName: (t?.project && typeof t.project==='object' && 'name' in t.project)? t.project.name: undefined,
        personaName: (populated as any).persona?.name,
        nextRun: populated.nextRun,
        anchorDate: (populated as any).anchorDate,
        recurrenceRule: friendlyCron(populated.recurrenceRule),
        createdBy: populated.createdBy?.toString(),
      };
    }

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:updated', payload);
    }

    res.json(payload);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update recurring schedule');
  }
};

// Delete a recurring schedule
export const deleteRecurringSchedule = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(schedule.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    await schedule.deleteOne();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:deleted', { _id: id });
    }

    res.json({ success: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete recurring schedule');
  }
};

// List all recurring schedules (optionally filter by test or user)
export const getRecurringSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { testId, createdBy } = req.query;
    const filter: any = {};
    if (testId) filter.test = testId;
    if (createdBy) filter.createdBy = createdBy;
    
    const schedules = await TestSchedule.find(filter).populate('test persona');
    
    // Filter by workspace access
    const accessibleSchedules = [];
    for (const schedule of schedules) {
      const test = await Test.findById(schedule.test).populate('createdBy');
      if (!test) continue;
      const creator = (test as any).createdBy;
      const hasAccess = await checkWorkspaceAccess(creator._id.toString(), req.workspaceId);
      if (hasAccess) {
        accessibleSchedules.push(schedule);
      }
    }
    
    res.json(accessibleSchedules);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get recurring schedules');
  }
};

// Create a one-off scheduled test run
export const scheduleTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // ----- Billing: feature-flag check for manual scheduled test run (boolean) -----
    try {
      const perm = await checkPermission(req.workspaceId, {
        featureId: 'scheduled_runs', // boolean feature – no balance deduction
      });
      if (!perm.allowed) {
        return res.status(402).json({ error: 'Scheduling test runs is not available on current plan', code: perm.code });
      }
    } catch (billErr: any) {
      console.error('Billing check failed (scheduleTestRun):', billErr);
      return handleUnexpectedError(res, billErr, 'Billing check failed');
    }
    
    const { testId, personaId, scheduledFor } = req.body;
    if (!testId || !personaId || !scheduledFor) {
      return res.status(400).json({ error: "testId, personaId, and scheduledFor are required." });
    }
    
    const allowed = await checkTestScheduleWorkspaceAccess(testId, req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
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
      // parentScheduleId intentionally omitted for one-off scheduled run
      workspace: req.workspaceId,
    });

    // Real-time updates
    const io = req.app.get('io');

    // Attach personaName for UI
    const testRunPayload = { ...testRun.toObject(), personaName: persona.name };

    if (io) {
      io.emit('testRun:scheduled', { testRun: testRunPayload });
    }

    // Ensure persona is in test.personas
    if (!test.personas.some((p:any)=>p.toString()===personaId)) {
      test.personas.push(personaId);
      await test.save();
      if (io) io.emit('test:updated', test);
    }
    res.status(201).json(testRun);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to schedule test run');
  }
};

// Update a scheduled test run
export const updateScheduledTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(testRun.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    const update = { ...req.body } as any;
    // If client sent personaId, map it to the actual persona field
    if (update.personaId) {
      testRun.persona = update.personaId;
      delete update.personaId;
    }
    Object.assign(testRun, update);
    await testRun.save();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      // Re-populate persona name for payload
      try {
        const personaDoc = await Persona.findById(testRun.persona, 'name');
        const payload = { ...testRun.toObject(), personaName: personaDoc?.name };
        io.emit('testRun:scheduled', { testRun: payload });
      } catch {}
    }

    res.json(testRun);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to update scheduled test run');
  }
};

// Delete/cancel a scheduled test run
export const deleteScheduledTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(testRun.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    await testRun.deleteOne();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:deleted', { testRunId: id });
    }

    res.json({ success: true });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to delete scheduled test run');
  }
};

// Cancel a scheduled test run (pending)
export const cancelScheduledTestRun = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(testRun.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (testRun.status !== 'pending') {
      return res.status(400).json({ error: "Only pending scheduled test runs can be cancelled" });
    }
    testRun.status = 'cancelled';
    testRun.finishedAt = new Date();
    await testRun.save();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('testRun:stopped', { testRunId: testRun._id });
    }

    res.json({ success: true, testRun });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to cancel scheduled test run');
  }
};

// Cancel a recurring schedule (set active to false)
export const cancelRecurringSchedule = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const { id } = req.params;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Recurring schedule not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(schedule.test.toString(), req.workspaceId);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    if (!schedule.active) {
      return res.status(400).json({ error: "Recurring schedule is already inactive" });
    }
    schedule.active = false;
    await schedule.save();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:updated', schedule);
    }

    res.json({ success: true, schedule });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to cancel recurring schedule');
  }
};

// List all schedules (recurring) for the requesting workspace (trashed = false)
export const getWorkspaceSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    // Get all tests in the workspace first
    const workspaceTests = await getWorkspaceTests(req.workspaceId);
    const testIds = workspaceTests.map(test => test._id);

    // Fetch non-trashed schedules for workspace tests
    const schedules = await TestSchedule.find({ 
      test: { $in: testIds },
      trashed: { $ne: true } 
    })
      .populate({ path: 'test', select: 'name description project trashed', populate: { path: 'project', select: 'name' } })
      .populate({ path: 'persona', select: 'name' });

    const result: Array<{ _id: string; testId: string; testName: string; testDescription?: string; projectName?: string; personaName?: string; nextRun: Date; anchorDate?: Date; recurrenceRule?: string; createdBy: string }> = [];

    // Helper to convert cron string (min hr dom mon dow) to friendly description
    const friendlyCron = (rule: string | undefined): string | undefined => {
      if (!rule) return undefined;
      const parts = rule.trim().split(/\s+/);
      if (parts.length !== 5) return rule; // Unknown format, keep as is
      const [minStr, hrStr, domStr, , dowStr] = parts;
      const min = parseInt(minStr, 10);
      const hr = parseInt(hrStr, 10);
      const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;

      const ordinal = (n: number) => {
        const s = ["th", "st", "nd", "rd"], v = n % 100;
        return n + (s[(v - 20) % 10] || s[v] || s[0]);
      };

      if (domStr === "*" && dowStr === "*") {
        return `Daily at ${time}`;
      }
      if (domStr === "*" && dowStr !== "*") {
        const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const dow = parseInt(dowStr, 10);
        const dayName = dayNames[dow] ?? `Day ${dow}`;
        return `Weekly on ${dayName} at ${time}`;
      }
      if (domStr !== "*" && dowStr === "*") {
        const dom = parseInt(domStr, 10);
        return `Monthly on the ${ordinal(dom)} at ${time}`;
      }
      return rule; // fallback
    };

    for (const sch of schedules) {
      const t: any = sch.test;
      if (!t || t.trashed) continue;

      result.push({
        _id: (sch as any)._id.toString(),
        testId: (t as any)._id.toString(),
        testName: t.name,
        testDescription: t.description,
        projectName: (t.project && typeof t.project === 'object' && 'name' in t.project) ? (t.project as any).name : undefined,
        personaName: (sch as any).persona?.name,
        nextRun: sch.nextRun,
        anchorDate: (sch as any).anchorDate,
        recurrenceRule: friendlyCron((sch as any).recurrenceRule),
        createdBy: (sch as any).createdBy?.toString(),
      });
    }

    // Sort by nextRun descending so the most recent upcoming run appears first
    result.sort((a, b) => b.nextRun.getTime() - a.nextRun.getTime());

    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get workspace schedules');
  }
};

// Move a schedule to trash (soft delete)
export const moveScheduleToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const schedule = await TestSchedule.findById(req.params.id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(schedule.test.toString(), req.workspaceId);
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    schedule.trashed = true;
    // Disable the schedule so the background worker no longer executes it
    schedule.active = false;
    await schedule.save();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:trashed', { schedule });
    }

    res.json({ message: "Schedule moved to trash", schedule });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to move schedule to trash');
  }
};

// Restore schedule from trash
export const restoreScheduleFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }
    
    const schedule = await TestSchedule.findById(req.params.id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    
    const allowed = await checkTestScheduleWorkspaceAccess(schedule.test.toString(), req.workspaceId);
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    schedule.trashed = false;
    // Reactivate schedule so recurring worker will pick it up again
    schedule.active = true;
    await schedule.save();

    // --- Realtime emit ---
    const io = req.app.get('io');

    // Build friendly payload (flattened)
    const populated = await TestSchedule.findById(schedule._id)
      .populate({ path: 'test', select: 'name description project', populate: { path: 'project', select: 'name' } })
      .populate({ path: 'persona', select: 'name' });

    const friendlyCron = (rule?: string): string | undefined => {
      if (!rule) return undefined;
      const parts = rule.trim().split(/\s+/);
      const ordinal = (n:number)=>{const s=["th","st","nd","rd"],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0]);};
      if(parts.length===5){const[minStr,hrStr,domStr,,dowStr]=parts;const min=parseInt(minStr,10);const hr=parseInt(hrStr,10);const time=`${String(hr).padStart(2,"0")}:${String(min).padStart(2,"0")}`;if(domStr==='*'&&dowStr==='*')return`Daily at ${time} UTC`;if(domStr==='*'&&dowStr!=='*'){const dayNames=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];return`Weekly on ${dayNames[parseInt(dowStr,10)]} at ${time} UTC`;}if(domStr!=='*'&&dowStr==='*')return`Monthly on the ${ordinal(parseInt(domStr,10))} at ${time} UTC`;}
      return rule;
    };

    let payload:any = populated?.toObject();
    if(populated){
      const t:any = populated.test;
      payload = {
        _id: (populated as any)._id.toString(),
        testId: t?._id?.toString(),
        testName: t?.name,
        testDescription: t?.description,
        projectName: (t?.project && typeof t.project==='object' && 'name' in t.project)? t.project.name: undefined,
        personaName: (populated as any).persona?.name,
        nextRun: populated.nextRun,
         anchorDate: (populated as any).anchorDate,
        recurrenceRule: friendlyCron(populated.recurrenceRule),
        createdBy: populated.createdBy?.toString(),
      };
    }

    if (io) {
      io.emit('schedule:restored', { schedule: payload });
    }

    res.json({ message: "Schedule restored", schedule: payload });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to restore schedule from trash');
  }
};

// List all trashed schedules (recurring) for the requesting workspace
export const getTrashedSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Get all tests in the workspace first
    const workspaceTests = await getWorkspaceTests(req.workspaceId);
    const testIds = workspaceTests.map(test => test._id);

    // Fetch trashed schedules for workspace tests
    const TestSchedule = (await import('../models/testSchedule.model')).default;
    const schedules = await TestSchedule.find({ 
      test: { $in: testIds },
      trashed: true 
    })
      .populate({ path: 'test', populate: { path: 'createdBy' } })
      .populate('persona')
      .sort({ createdAt: -1 });

    const friendlyCron = (rule?: string): string | undefined => {
      if (!rule) return undefined;
      const parts = rule.trim().split(/\s+/);
      // Helper for ordinal suffix
      const ordinal = (n: number) => {
        const s = ["th","st","nd","rd"], v = n % 100;
        return n + (s[(v-20)%10] || s[v] || s[0]);
      };

      if (parts.length === 5) {
        // min hr dom mon dow
        const [minStr, hrStr, domStr, , dowStr] = parts;
        const min = parseInt(minStr, 10);
        const hr = parseInt(hrStr, 10);
        const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
        if (domStr === '*' && dowStr === '*') return `Daily at ${time}`;
        if (domStr === '*' && dowStr !== '*') {
          const dayNames = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
          const dow = parseInt(dowStr, 10);
          return `Weekly on ${dayNames[dow] ?? 'day '+dow} at ${time}`;
        }
        if (domStr !== '*' && dowStr === '*') {
          const dom = parseInt(domStr, 10);
          return `Monthly on the ${ordinal(dom)} at ${time}`;
        }
        return rule;
      }
      if (parts.length === 6) {
        // sec min hr dom mon dow
        const [, minStr, hrStr, domStr, , dowStr] = parts;
        const min = parseInt(minStr, 10);
        const hr = parseInt(hrStr, 10);
        const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
        if (domStr === '*' && dowStr === '*') return `Daily at ${time}`;
        if (domStr === '*' && dowStr !== '*') return `Weekly on ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][parseInt(dowStr,10)] || 'day '+dowStr} at ${time}`;
        if (domStr !== '*' && dowStr === '*') return `Monthly on the ${ordinal(parseInt(domStr,10))} at ${time}`;
        return rule;
      }
      return rule;
    };

    const result = schedules.map(schedule => ({
      _id: (schedule as any)._id.toString(),
      testId: (schedule.test as any)?._id?.toString(),
      testName: (schedule.test as any)?.name,
      testDescription: (schedule.test as any)?.description,
      projectName: ((schedule.test as any)?.project && typeof (schedule.test as any).project === 'object' && 'name' in (schedule.test as any).project) ? (schedule.test as any).project.name : undefined,
      personaName: (schedule.persona as any)?.name,
      nextRun: schedule.nextRun,
      recurrenceRule: friendlyCron(schedule.recurrenceRule),
      trashed: true,
      createdBy: (schedule as any).createdBy?.toString(),
    }));

    res.json(result);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to get trashed schedules');
  }
};

// Empty trash - permanently delete all trashed test schedules for the user's workspace
export const emptyTestScheduleTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Get all tests in the workspace first
    const workspaceTests = await getWorkspaceTests(req.workspaceId);
    const testIds = workspaceTests.map(test => test._id);

    // Fetch trashed schedules for workspace tests
    const TestSchedule = (await import('../models/testSchedule.model')).default;
    const schedules = await TestSchedule.find({ 
      test: { $in: testIds },
      trashed: true 
    });

    let deletedCount = 0;
    const io = req.app.get('io');

    for (const schedule of schedules) {
      await schedule.deleteOne();
      deletedCount++;
      
      if (io) {
        io.emit('testSchedule:deleted', { _id: schedule._id });
      }
    }

    // Emit Socket.IO event for real-time updates
    if (io) {
      io.emit('testSchedule:trashEmptied', { deletedCount });
    }

    res.json({ message: `${deletedCount} test schedules permanently deleted from trash`, deletedCount });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to empty test schedule trash');
  }
}; 