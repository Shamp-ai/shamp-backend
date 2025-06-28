import { Request, Response } from "express";
import TestSchedule from '../models/testSchedule.model';
import Test from '../models/test.model';
import Persona from '../models/persona.model';
import cronParser from 'cron-parser';
import TestRun from '../models/testrun.model';
import User from '../models/user.model';

async function checkTestScheduleAdminGroup(testId: string, userId: string) {
  const test = await Test.findById(testId).populate('createdBy');
  if (!test) return false;
  const creator = (test as any).createdBy;
  let owningAdminId;
  if (!creator.invitedBy) {
    owningAdminId = creator._id.toString();
  } else {
    owningAdminId = creator.invitedBy.toString();
  }
  const requestingUser = await User.findById(userId);
  if (!requestingUser) return false;
  if (!requestingUser.invitedBy) {
    return requestingUser._id.toString() === owningAdminId;
  } else {
    return requestingUser.invitedBy.toString() === owningAdminId;
  }
}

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
    const allowed = await checkTestScheduleAdminGroup(testId, req.user._id.toString());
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

    // --- Real-time updates ---
    const io = req.app.get('io');

    // Ensure persona is included in test.personas
    if (!test.personas.some((p:any)=>p.toString()===personaId)) {
      test.personas.push(personaId);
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
      _id: schedule._id.toString(),
      testId: test._id.toString(),
      testName: test.name,
      testDescription: test.description,
      projectName: (test.project && typeof test.project==='object' && 'name' in test.project) ? (test.project as any).name : undefined,
      personaName: persona.name,
      nextRun,
      recurrenceRule: friendlyCron(recurrenceRule),
    };

    if (io) {
      io.emit('schedule:created', payload);
    }
    res.status(201).json(payload);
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
    const allowed = await checkTestScheduleAdminGroup(schedule.test.toString(), req.user._id.toString());
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (recurrenceRule) {
      try { cronParser.parse(recurrenceRule); } catch { return res.status(400).json({ error: "Invalid cron rule" }); }
      schedule.recurrenceRule = recurrenceRule;
      // Recalculate next run
      const interval = cronParser.parse(recurrenceRule);
      schedule.nextRun = interval.next().toDate();
    }
    if (typeof active === 'boolean') schedule.active = active;
    await schedule.save();

    // Build friendly payload similar to getAdminGroupSchedules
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
        _id: populated._id.toString(),
        testId: t?._id?.toString(),
        testName: t?.name,
        testDescription: t?.description,
        projectName: (t?.project && typeof t.project==='object' && 'name' in t.project)? t.project.name: undefined,
        personaName: (populated as any).persona?.name,
        nextRun: populated.nextRun,
        recurrenceRule: friendlyCron(populated.recurrenceRule),
      };
    }

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:updated', payload);
    }

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a recurring schedule
export const deleteRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    const allowed = await checkTestScheduleAdminGroup(schedule.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// List all recurring schedules (optionally filter by test or user)
export const getRecurringSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const { testId, createdBy } = req.query;
    const filter: any = {};
    if (testId) filter.test = testId;
    if (createdBy) filter.createdBy = createdBy;
    const schedules = await TestSchedule.find(filter).populate('test persona');
    // Filter by admin group access
    const accessibleSchedules = [];
    for (const schedule of schedules) {
      const test = await Test.findById(schedule.test).populate('createdBy');
      if (!test) continue;
      const creator = (test as any).createdBy;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        if (requestingUser._id.toString() === owningAdminId) {
          accessibleSchedules.push(schedule);
        }
      } else {
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          accessibleSchedules.push(schedule);
        }
      }
    }
    res.json(accessibleSchedules);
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
    const allowed = await checkTestScheduleAdminGroup(testId, req.user._id.toString());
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
      startedAt: null,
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a scheduled test run
export const updateScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    const allowed = await checkTestScheduleAdminGroup(testRun.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete/cancel a scheduled test run
export const deleteScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    const allowed = await checkTestScheduleAdminGroup(testRun.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Cancel a scheduled test run (pending)
export const cancelScheduledTestRun = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const testRun = await TestRun.findById(id);
    if (!testRun) return res.status(404).json({ error: "Scheduled test run not found" });
    const allowed = await checkTestScheduleAdminGroup(testRun.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Cancel a recurring schedule (set active to false)
export const cancelRecurringSchedule = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const schedule = await TestSchedule.findById(id);
    if (!schedule) return res.status(404).json({ error: "Recurring schedule not found" });
    const allowed = await checkTestScheduleAdminGroup(schedule.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// List all schedules (recurring) for the requesting admin group (trashed = false)
export const getAdminGroupSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }

    // Determine admin group id
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch non-trashed schedules with test & persona populated
    const schedules = await TestSchedule.find({ trashed: { $ne: true } })
      .populate({ path: 'test', select: 'name description project createdBy trashed', populate: { path: 'project', select: 'name' } })
      .populate({ path: 'persona', select: 'name' });

    const result: Array<{ _id: string; testId: string; testName: string; testDescription?: string; projectName?: string; personaName?: string; nextRun: Date; recurrenceRule?: string }> = [];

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

      // admin group match
      const creator: any = t.createdBy;
      const owningAdminId = creator && creator.invitedBy ? creator.invitedBy.toString() : creator?._id?.toString();
      if (owningAdminId !== adminId) continue;

      result.push({
        _id: sch._id.toString(),
        testId: t._id.toString(),
        testName: t.name,
        testDescription: t.description,
        projectName: (t.project && typeof t.project === 'object' && 'name' in t.project) ? (t.project as any).name : undefined,
        personaName: (sch as any).persona?.name,
        nextRun: sch.nextRun,
        recurrenceRule: friendlyCron((sch as any).recurrenceRule),
      });
    }

    // Sort by nextRun descending so the most recent upcoming run appears first
    result.sort((a, b) => b.nextRun.getTime() - a.nextRun.getTime());

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Move a schedule to trash (soft delete)
export const moveScheduleToTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const schedule = await TestSchedule.findById(req.params.id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    const allowed = await checkTestScheduleAdminGroup(schedule.test.toString(), req.user._id.toString());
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
    res.status(500).json({ error: (err as Error).message });
  }
};

// Restore schedule from trash
export const restoreScheduleFromTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const schedule = await TestSchedule.findById(req.params.id);
    if (!schedule) return res.status(404).json({ error: "Schedule not found" });
    const allowed = await checkTestScheduleAdminGroup(schedule.test.toString(), req.user._id.toString());
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    schedule.trashed = false;
    // Reactivate schedule so recurring worker will pick it up again
    schedule.active = true;
    await schedule.save();

    // --- Realtime emit ---
    const io = req.app.get('io');
    if (io) {
      io.emit('schedule:restored', { schedule });
    }

    res.json({ message: "Schedule restored", schedule });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// List all trashed schedules (recurring) for the requesting admin group
export const getTrashedSchedules = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch trashed schedules for this admin group
    const TestSchedule = (await import('../models/testSchedule.model')).default;
    const schedules = await TestSchedule.find({ trashed: true })
      .populate({ path: 'test', populate: { path: 'createdBy' } })
      .populate('persona')
      .sort({ createdAt: -1 });

    const accessible = schedules.filter(schedule => {
      const test = schedule.test as any;
      if (!test || !test.createdBy) return false;
      const creator = test.createdBy;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return owningAdminId === adminId;
    });

    const friendlyCron = (rule: string | undefined): string | undefined => {
      if (!rule) return undefined;
      const parts = rule.split(' ');
      if (parts.length === 6) {
        const [sec, min, hour, day, month, dow] = parts;
        const ordinal = (n: number) => { const s = ["th","st","nd","rd"], v = n % 100; return n + (s[(v-20)%10] || s[v] || s[0]); };
        if (min === '0' && hour === '0' && day === '*' && month === '*' && dow === '*') return 'Daily at midnight';
        if (min === '0' && hour === '0' && day === '*' && month === '*' && dow !== '*') return `Weekly on ${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][parseInt(dow)] || 'Unknown'}`;
        if (min === '0' && hour === '0' && day !== '*' && month === '*' && dow === '*') return `Monthly on the ${ordinal(parseInt(day))}`;
        if (min !== '*' && hour !== '*' && day === '*' && month === '*' && dow === '*') return `Daily at ${hour}:${min.padStart(2, '0')}`;
        if (min !== '*' && hour !== '*' && day !== '*' && month !== '*' && dow === '*') return `On ${month}/${day} at ${hour}:${min.padStart(2, '0')}`;
        return `Custom: ${rule}`;
      }
      return rule;
    };

    const result = accessible.map(schedule => ({
      _id: schedule._id,
      test: schedule.test ? { _id: (schedule.test as any)._id, name: (schedule.test as any).name } : null,
      persona: schedule.persona ? { _id: (schedule.persona as any)._id, name: (schedule.persona as any).name } : null,
      nextRun: schedule.nextRun,
      recurrenceRule: schedule.recurrenceRule,
      friendlyCron: friendlyCron(schedule.recurrenceRule),
      active: schedule.active,
      trashed: true,
      createdAt: (schedule as any).createdAt,
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Empty trash - permanently delete all trashed test schedules for the user's admin group
export const emptyTestScheduleTrash = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Fetch trashed schedules for this admin group
    const TestSchedule = (await import('../models/testSchedule.model')).default;
    const schedules = await TestSchedule.find({ trashed: true })
      .populate({ path: 'test', populate: { path: 'createdBy' } });

    const accessible = schedules.filter(schedule => {
      const test = schedule.test as any;
      if (!test || !test.createdBy) return false;
      const creator = test.createdBy;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return owningAdminId === adminId;
    });

    let deletedCount = 0;
    const io = req.app.get('io');

    for (const schedule of accessible) {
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
    res.status(500).json({ error: (err as Error).message });
  }
}; 