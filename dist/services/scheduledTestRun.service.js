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
exports.startScheduledTestRunWorker = startScheduledTestRunWorker;
exports.processScheduledTestRuns = processScheduledTestRuns;
exports.processRecurringSchedules = processRecurringSchedules;
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const test_model_1 = __importDefault(require("../models/test.model"));
const project_model_1 = __importDefault(require("../models/project.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const testSchedule_model_1 = __importDefault(require("../models/testSchedule.model"));
const testrun_controller_1 = require("../controllers/testrun.controller");
const node_cron_1 = __importDefault(require("node-cron"));
const cron_parser_1 = __importDefault(require("cron-parser"));
// Hold a reference to the Socket.IO server created in index.ts so that the
// background worker can emit real-time events.
let ioInstance = null;
/**
 * Initialise and start the scheduled-test-run background worker.
 * Must be called **after** the Socket.IO server has been created so we can
 * broadcast events when a scheduled run begins.
 */
function startScheduledTestRunWorker(io) {
    if (io)
        ioInstance = io;
    // Start the cron job every minute (existing logic untouched)
    node_cron_1.default.schedule('* * * * *', async () => {
        await processRecurringSchedules();
        await processScheduledTestRuns();
    });
    console.log('Scheduled test run worker (including recurring) started (runs every minute)');
}
// Helper to emit through the shared io instance (if available)
function emit(event, payload) {
    if (ioInstance)
        ioInstance.emit(event, payload);
}
// This is a simple polling worker. In production, use a job queue or scheduler.
async function processScheduledTestRuns() {
    const now = new Date();
    // Find all pending runs whose scheduledFor time has arrived
    const pendingRuns = await testrun_model_1.default.find({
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
            const test = await test_model_1.default.findById(run.test);
            if (!test)
                throw new Error('Test not found');
            const project = await project_model_1.default.findById(test.project);
            if (!project)
                throw new Error('Project not found');
            // Decide which persona to use (explicit on run, else test default)
            let personaId = run.persona || test.persona;
            const persona = await persona_model_1.default.findById(personaId);
            if (!persona)
                throw new Error('Persona not found');
            const updatedRun = await (0, testrun_controller_1.runBrowserUseTestRunCore)({
                testId: String(run.test),
                userId: String(run.createdBy),
                personaId: personaId ? String(personaId) : undefined,
                io: ioInstance,
                existingRun: run,
            });
            // Emit real-time update *after* task creation so controls work
            try {
                emit('testRun:started', { testRun: { ...updatedRun.toObject(), personaName: persona.name } });
            }
            catch { /* non-fatal */ }
        }
        catch (err) {
            run.status = 'failed';
            run.error = err.message;
            await run.save();
        }
    }
}
// Recurring schedule worker
async function processRecurringSchedules() {
    const now = new Date();
    // Send upcoming notifications (30-minute window)
    const upcomingWindow = new Date(now.getTime() + 30 * 60 * 1000);
    const upcomingSchedules = await testSchedule_model_1.default.find({ active: true, upcomingNotified: false, nextRun: { $gt: now, $lte: upcomingWindow } });
    for (const schedule of upcomingSchedules) {
        try {
            const { createScheduleRunUpcomingNotification } = await Promise.resolve().then(() => __importStar(require('../utils/notifications')));
            await createScheduleRunUpcomingNotification(String(schedule._id), schedule.nextRun);
        }
        catch (err) {
            console.error('Could not create schedule upcoming notification', err);
        }
        // Send email notification for upcoming scheduled test run
        try {
            const User = (await Promise.resolve().then(() => __importStar(require('../models/user.model')))).default;
            const { sendTemplatedEmail } = await Promise.resolve().then(() => __importStar(require('../services/emailTemplate.service')));
            const TestSchedule = (await Promise.resolve().then(() => __importStar(require('../models/testSchedule.model')))).default;
            // Populate schedule with test and persona details for email
            await schedule.populate(['test', 'persona', 'createdBy']);
            const creator = schedule.createdBy;
            if (creator && creator.email) {
                const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || 'http://localhost:3000';
                const scheduleLink = `${FRONTEND_BASE_URL}/tests/${schedule.test}/schedule-run/${schedule._id}`;
                const testName = schedule.test?.name || 'Unknown Test';
                const personaName = schedule.persona?.name || 'Unknown Persona';
                const runTime = schedule.nextRun.toLocaleString();
                await sendTemplatedEmail({
                    to: creator.email,
                    subject: 'Scheduled test run upcoming',
                    template: 'schedule-upcoming',
                    data: { testName, personaName, runTime, scheduleLink },
                });
            }
        }
        catch (emailErr) {
            console.error('Failed to send scheduled test run upcoming email:', emailErr);
        }
    }
    // Process any schedules whose nextRun is due or past
    const schedules = await testSchedule_model_1.default.find({ active: true, nextRun: { $lte: now } });
    for (const schedule of schedules) {
        try {
            let nextRun = schedule.nextRun;
            // Loop to catch up on all missed runs
            while (nextRun <= now) {
                // Check for existing TestRun to avoid duplicates
                const existingRun = await testrun_model_1.default.findOne({
                    test: schedule.test,
                    persona: schedule.persona,
                    scheduledFor: nextRun,
                    parentScheduleId: schedule._id,
                });
                if (!existingRun) {
                    await testrun_model_1.default.create({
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
                const interval = cron_parser_1.default.parse(schedule.recurrenceRule, { currentDate: nextRun });
                nextRun = interval.next().toDate();
            }
            schedule.nextRun = nextRun;
            schedule.upcomingNotified = false;
            await schedule.save();
        }
        catch (err) {
            // Log error but continue with other schedules
            console.error(`Failed to process schedule ${schedule._id}:`, err);
        }
    }
}
// To use: startScheduledTestRunWorker(io) is invoked from index.ts after the
// Socket.IO server is created. 
