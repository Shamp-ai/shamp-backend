"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.emptyTestScheduleTrash = exports.getTrashedSchedules = exports.restoreScheduleFromTrash = exports.moveScheduleToTrash = exports.getWorkspaceSchedules = exports.cancelRecurringSchedule = exports.cancelScheduledTestRun = exports.deleteScheduledTestRun = exports.updateScheduledTestRun = exports.scheduleTestRun = exports.getRecurringSchedules = exports.deleteRecurringSchedule = exports.updateRecurringSchedule = exports.createRecurringSchedule = void 0;
const testSchedule_model_1 = __importDefault(require("../models/testSchedule.model"));
const test_model_1 = __importDefault(require("../models/test.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const cron_parser_1 = __importDefault(require("cron-parser"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const errors_1 = require("../utils/errors");
// Create a recurring schedule
const createRecurringSchedule = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // ----- Billing: feature-flag check for recurring schedules (boolean) -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'recurring_scheduled_runs', // boolean feature – no balance deduction
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Recurring schedules feature not available on current plan', code: perm.code });
            }
        }
        catch (billErr) {
            console.error('Billing check failed (createRecurringSchedule):', billErr);
            return (0, errors_1.handleUnexpectedError)(res, billErr, 'Billing check failed');
        }
        const { testId, personaId, recurrenceRule } = req.body;
        if (!testId || !personaId || !recurrenceRule) {
            return res.status(400).json({ error: "testId, personaId, and recurrenceRule are required." });
        }
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(testId, req.workspaceId);
        if (!allowed) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Validate cron rule
        try {
            cron_parser_1.default.parse(recurrenceRule);
        }
        catch {
            return res.status(400).json({ error: "Invalid cron rule" });
        }
        // Validate test and persona
        const test = await test_model_1.default.findById(testId);
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        const persona = await persona_model_1.default.findById(personaId);
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        // Calculate next run
        const interval = cron_parser_1.default.parse(recurrenceRule);
        const nextRun = interval.next().toDate();
        const schedule = await testSchedule_model_1.default.create({
            test: testId,
            persona: personaId,
            recurrenceRule,
            nextRun,
            active: true,
            createdBy: req.user._id,
            workspace: req.workspaceId,
        });
        // --- Real-time updates ---
        const io = req.app.get('io');
        // Ensure persona is included in test.personas
        if (!test.personas.some((p) => p.toString() === personaId)) {
            test.personas.push(personaId);
            await test.save();
            if (io)
                io.emit('test:updated', test);
        }
        // Build friendly payload
        const friendlyCron = (rule) => {
            const parts = rule.trim().split(/\s+/);
            if (parts.length !== 5)
                return rule;
            const [minStr, hrStr, domStr, , dowStr] = parts;
            const min = parseInt(minStr, 10);
            const hr = parseInt(hrStr, 10);
            const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
            const ordinal = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
            if (domStr === '*' && dowStr === '*')
                return `Daily at ${time}`;
            if (domStr === '*' && dowStr !== '*') {
                const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                const dow = parseInt(dowStr, 10);
                return `Weekly on ${dayNames[dow] ?? 'Day ' + dow} at ${time}`;
            }
            if (domStr !== '*' && dowStr === '*') {
                const dom = parseInt(domStr, 10);
                return `Monthly on the ${ordinal(dom)} at ${time}`;
            }
            return rule;
        };
        const payload = {
            _id: schedule._id.toString(),
            testId: test._id.toString(),
            testName: test.name,
            testDescription: test.description,
            projectName: (test.project && typeof test.project === 'object' && 'name' in test.project) ? test.project.name : undefined,
            personaName: persona.name,
            nextRun,
            recurrenceRule: friendlyCron(recurrenceRule),
            createdBy: req.user._id.toString(),
        };
        if (io) {
            io.emit('schedule:created', payload);
        }
        res.status(201).json(payload);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create recurring schedule');
    }
};
exports.createRecurringSchedule = createRecurringSchedule;
// Update a recurring schedule
const updateRecurringSchedule = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const { recurrenceRule, active } = req.body;
        const schedule = await testSchedule_model_1.default.findById(id);
        if (!schedule)
            return res.status(404).json({ error: "Schedule not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(schedule.test.toString(), req.workspaceId);
        if (!allowed) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        if (recurrenceRule) {
            try {
                cron_parser_1.default.parse(recurrenceRule);
            }
            catch {
                return res.status(400).json({ error: "Invalid cron rule" });
            }
            schedule.recurrenceRule = recurrenceRule;
            // Recalculate next run
            const interval = cron_parser_1.default.parse(recurrenceRule);
            schedule.nextRun = interval.next().toDate();
        }
        if (typeof active === 'boolean')
            schedule.active = active;
        await schedule.save();
        // Build friendly payload similar to getWorkspaceSchedules
        const populated = await testSchedule_model_1.default.findById(schedule._id)
            .populate({ path: 'test', select: 'name description project', populate: { path: 'project', select: 'name' } })
            .populate({ path: 'persona', select: 'name' });
        const friendlyCron = (rule) => {
            if (!rule)
                return undefined;
            const parts = rule.trim().split(/\s+/);
            if (parts.length !== 5)
                return rule;
            const [minStr, hrStr, domStr, , dowStr] = parts;
            const min = parseInt(minStr, 10);
            const hr = parseInt(hrStr, 10);
            const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
            const ordinal = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
            if (domStr === '*' && dowStr === '*')
                return `Daily at ${time}`;
            if (domStr === '*' && dowStr !== '*') {
                const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                const dow = parseInt(dowStr, 10);
                return `Weekly on ${dayNames[dow] ?? 'Day ' + dow} at ${time}`;
            }
            if (domStr !== '*' && dowStr === '*') {
                const dom = parseInt(domStr, 10);
                return `Monthly on the ${ordinal(dom)} at ${time}`;
            }
            return rule;
        };
        let payload = populated?.toObject();
        if (populated) {
            const t = populated.test;
            payload = {
                _id: populated._id.toString(),
                testId: t?._id?.toString(),
                testName: t?.name,
                testDescription: t?.description,
                projectName: (t?.project && typeof t.project === 'object' && 'name' in t.project) ? t.project.name : undefined,
                personaName: populated.persona?.name,
                nextRun: populated.nextRun,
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update recurring schedule');
    }
};
exports.updateRecurringSchedule = updateRecurringSchedule;
// Delete a recurring schedule
const deleteRecurringSchedule = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const schedule = await testSchedule_model_1.default.findById(id);
        if (!schedule)
            return res.status(404).json({ error: "Schedule not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(schedule.test.toString(), req.workspaceId);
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete recurring schedule');
    }
};
exports.deleteRecurringSchedule = deleteRecurringSchedule;
// List all recurring schedules (optionally filter by test or user)
const getRecurringSchedules = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { testId, createdBy } = req.query;
        const filter = {};
        if (testId)
            filter.test = testId;
        if (createdBy)
            filter.createdBy = createdBy;
        const schedules = await testSchedule_model_1.default.find(filter).populate('test persona');
        // Filter by workspace access
        const accessibleSchedules = [];
        for (const schedule of schedules) {
            const test = await test_model_1.default.findById(schedule.test).populate('createdBy');
            if (!test)
                continue;
            const creator = test.createdBy;
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId);
            if (hasAccess) {
                accessibleSchedules.push(schedule);
            }
        }
        res.json(accessibleSchedules);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get recurring schedules');
    }
};
exports.getRecurringSchedules = getRecurringSchedules;
// Create a one-off scheduled test run
const scheduleTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // ----- Billing: feature-flag check for manual scheduled test run (boolean) -----
        try {
            const perm = await (0, autumn_service_1.checkPermission)(req.workspaceId, {
                featureId: 'scheduled_runs', // boolean feature – no balance deduction
            });
            if (!perm.allowed) {
                return res.status(402).json({ error: 'Scheduling test runs is not available on current plan', code: perm.code });
            }
        }
        catch (billErr) {
            console.error('Billing check failed (scheduleTestRun):', billErr);
            return (0, errors_1.handleUnexpectedError)(res, billErr, 'Billing check failed');
        }
        const { testId, personaId, scheduledFor } = req.body;
        if (!testId || !personaId || !scheduledFor) {
            return res.status(400).json({ error: "testId, personaId, and scheduledFor are required." });
        }
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(testId, req.workspaceId);
        if (!allowed) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Optionally validate test and persona exist
        const test = await test_model_1.default.findById(testId);
        if (!test)
            return res.status(404).json({ error: "Test not found" });
        const persona = await persona_model_1.default.findById(personaId);
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        const testRun = await testrun_model_1.default.create({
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
        if (!test.personas.some((p) => p.toString() === personaId)) {
            test.personas.push(personaId);
            await test.save();
            if (io)
                io.emit('test:updated', test);
        }
        res.status(201).json(testRun);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to schedule test run');
    }
};
exports.scheduleTestRun = scheduleTestRun;
// Update a scheduled test run
const updateScheduledTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id);
        if (!testRun)
            return res.status(404).json({ error: "Scheduled test run not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(testRun.test.toString(), req.workspaceId);
        if (!allowed) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        const update = { ...req.body };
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
                const personaDoc = await persona_model_1.default.findById(testRun.persona, 'name');
                const payload = { ...testRun.toObject(), personaName: personaDoc?.name };
                io.emit('testRun:scheduled', { testRun: payload });
            }
            catch { }
        }
        res.json(testRun);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update scheduled test run');
    }
};
exports.updateScheduledTestRun = updateScheduledTestRun;
// Delete/cancel a scheduled test run
const deleteScheduledTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id);
        if (!testRun)
            return res.status(404).json({ error: "Scheduled test run not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(testRun.test.toString(), req.workspaceId);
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete scheduled test run');
    }
};
exports.deleteScheduledTestRun = deleteScheduledTestRun;
// Cancel a scheduled test run (pending)
const cancelScheduledTestRun = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const testRun = await testrun_model_1.default.findById(id);
        if (!testRun)
            return res.status(404).json({ error: "Scheduled test run not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(testRun.test.toString(), req.workspaceId);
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to cancel scheduled test run');
    }
};
exports.cancelScheduledTestRun = cancelScheduledTestRun;
// Cancel a recurring schedule (set active to false)
const cancelRecurringSchedule = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const { id } = req.params;
        const schedule = await testSchedule_model_1.default.findById(id);
        if (!schedule)
            return res.status(404).json({ error: "Recurring schedule not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(schedule.test.toString(), req.workspaceId);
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to cancel recurring schedule');
    }
};
exports.cancelRecurringSchedule = cancelRecurringSchedule;
// List all schedules (recurring) for the requesting workspace (trashed = false)
const getWorkspaceSchedules = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Get all tests in the workspace first
        const workspaceTests = await (0, permissions_1.getWorkspaceTests)(req.workspaceId);
        const testIds = workspaceTests.map(test => test._id);
        // Fetch non-trashed schedules for workspace tests
        const schedules = await testSchedule_model_1.default.find({
            test: { $in: testIds },
            trashed: { $ne: true }
        })
            .populate({ path: 'test', select: 'name description project trashed', populate: { path: 'project', select: 'name' } })
            .populate({ path: 'persona', select: 'name' });
        const result = [];
        // Helper to convert cron string (min hr dom mon dow) to friendly description
        const friendlyCron = (rule) => {
            if (!rule)
                return undefined;
            const parts = rule.trim().split(/\s+/);
            if (parts.length !== 5)
                return rule; // Unknown format, keep as is
            const [minStr, hrStr, domStr, , dowStr] = parts;
            const min = parseInt(minStr, 10);
            const hr = parseInt(hrStr, 10);
            const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
            const ordinal = (n) => {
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
            const t = sch.test;
            if (!t || t.trashed)
                continue;
            result.push({
                _id: sch._id.toString(),
                testId: t._id.toString(),
                testName: t.name,
                testDescription: t.description,
                projectName: (t.project && typeof t.project === 'object' && 'name' in t.project) ? t.project.name : undefined,
                personaName: sch.persona?.name,
                nextRun: sch.nextRun,
                recurrenceRule: friendlyCron(sch.recurrenceRule),
                createdBy: sch.createdBy?.toString(),
            });
        }
        // Sort by nextRun descending so the most recent upcoming run appears first
        result.sort((a, b) => b.nextRun.getTime() - a.nextRun.getTime());
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get workspace schedules');
    }
};
exports.getWorkspaceSchedules = getWorkspaceSchedules;
// Move a schedule to trash (soft delete)
const moveScheduleToTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const schedule = await testSchedule_model_1.default.findById(req.params.id);
        if (!schedule)
            return res.status(404).json({ error: "Schedule not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(schedule.test.toString(), req.workspaceId);
        if (!allowed)
            return res.status(403).json({ error: "Forbidden" });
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to move schedule to trash');
    }
};
exports.moveScheduleToTrash = moveScheduleToTrash;
// Restore schedule from trash
const restoreScheduleFromTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const schedule = await testSchedule_model_1.default.findById(req.params.id);
        if (!schedule)
            return res.status(404).json({ error: "Schedule not found" });
        const allowed = await (0, permissions_1.checkTestScheduleWorkspaceAccess)(schedule.test.toString(), req.workspaceId);
        if (!allowed)
            return res.status(403).json({ error: "Forbidden" });
        schedule.trashed = false;
        // Reactivate schedule so recurring worker will pick it up again
        schedule.active = true;
        await schedule.save();
        // --- Realtime emit ---
        const io = req.app.get('io');
        // Build friendly payload (flattened)
        const populated = await testSchedule_model_1.default.findById(schedule._id)
            .populate({ path: 'test', select: 'name description project', populate: { path: 'project', select: 'name' } })
            .populate({ path: 'persona', select: 'name' });
        const friendlyCron = (rule) => {
            if (!rule)
                return undefined;
            const parts = rule.trim().split(/\s+/);
            const ordinal = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
            if (parts.length === 5) {
                const [minStr, hrStr, domStr, , dowStr] = parts;
                const min = parseInt(minStr, 10);
                const hr = parseInt(hrStr, 10);
                const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
                if (domStr === '*' && dowStr === '*')
                    return `Daily at ${time} UTC`;
                if (domStr === '*' && dowStr !== '*') {
                    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                    return `Weekly on ${dayNames[parseInt(dowStr, 10)]} at ${time} UTC`;
                }
                if (domStr !== '*' && dowStr === '*')
                    return `Monthly on the ${ordinal(parseInt(domStr, 10))} at ${time} UTC`;
            }
            return rule;
        };
        let payload = populated?.toObject();
        if (populated) {
            const t = populated.test;
            payload = {
                _id: populated._id.toString(),
                testId: t?._id?.toString(),
                testName: t?.name,
                testDescription: t?.description,
                projectName: (t?.project && typeof t.project === 'object' && 'name' in t.project) ? t.project.name : undefined,
                personaName: populated.persona?.name,
                nextRun: populated.nextRun,
                recurrenceRule: friendlyCron(populated.recurrenceRule),
                createdBy: populated.createdBy?.toString(),
            };
        }
        if (io) {
            io.emit('schedule:restored', { schedule: payload });
        }
        res.json({ message: "Schedule restored", schedule: payload });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to restore schedule from trash');
    }
};
exports.restoreScheduleFromTrash = restoreScheduleFromTrash;
// List all trashed schedules (recurring) for the requesting workspace
const getTrashedSchedules = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Get all tests in the workspace first
        const workspaceTests = await (0, permissions_1.getWorkspaceTests)(req.workspaceId);
        const testIds = workspaceTests.map(test => test._id);
        // Fetch trashed schedules for workspace tests
        const TestSchedule = (await Promise.resolve().then(() => __importStar(require('../models/testSchedule.model')))).default;
        const schedules = await TestSchedule.find({
            test: { $in: testIds },
            trashed: true
        })
            .populate({ path: 'test', populate: { path: 'createdBy' } })
            .populate('persona')
            .sort({ createdAt: -1 });
        const friendlyCron = (rule) => {
            if (!rule)
                return undefined;
            const parts = rule.trim().split(/\s+/);
            // Helper for ordinal suffix
            const ordinal = (n) => {
                const s = ["th", "st", "nd", "rd"], v = n % 100;
                return n + (s[(v - 20) % 10] || s[v] || s[0]);
            };
            if (parts.length === 5) {
                // min hr dom mon dow
                const [minStr, hrStr, domStr, , dowStr] = parts;
                const min = parseInt(minStr, 10);
                const hr = parseInt(hrStr, 10);
                const time = `${String(hr).padStart(2, "0")}:${String(min).padStart(2, "0")} UTC`;
                if (domStr === '*' && dowStr === '*')
                    return `Daily at ${time}`;
                if (domStr === '*' && dowStr !== '*') {
                    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                    const dow = parseInt(dowStr, 10);
                    return `Weekly on ${dayNames[dow] ?? 'day ' + dow} at ${time}`;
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
                if (domStr === '*' && dowStr === '*')
                    return `Daily at ${time}`;
                if (domStr === '*' && dowStr !== '*')
                    return `Weekly on ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][parseInt(dowStr, 10)] || 'day ' + dowStr} at ${time}`;
                if (domStr !== '*' && dowStr === '*')
                    return `Monthly on the ${ordinal(parseInt(domStr, 10))} at ${time}`;
                return rule;
            }
            return rule;
        };
        const result = schedules.map(schedule => ({
            _id: schedule._id.toString(),
            testId: schedule.test?._id?.toString(),
            testName: schedule.test?.name,
            testDescription: schedule.test?.description,
            projectName: (schedule.test?.project && typeof schedule.test.project === 'object' && 'name' in schedule.test.project) ? schedule.test.project.name : undefined,
            personaName: schedule.persona?.name,
            nextRun: schedule.nextRun,
            recurrenceRule: friendlyCron(schedule.recurrenceRule),
            trashed: true,
            createdBy: schedule.createdBy?.toString(),
        }));
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get trashed schedules');
    }
};
exports.getTrashedSchedules = getTrashedSchedules;
// Empty trash - permanently delete all trashed test schedules for the user's workspace
const emptyTestScheduleTrash = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Get all tests in the workspace first
        const workspaceTests = await (0, permissions_1.getWorkspaceTests)(req.workspaceId);
        const testIds = workspaceTests.map(test => test._id);
        // Fetch trashed schedules for workspace tests
        const TestSchedule = (await Promise.resolve().then(() => __importStar(require('../models/testSchedule.model')))).default;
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
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to empty test schedule trash');
    }
};
exports.emptyTestScheduleTrash = emptyTestScheduleTrash;
