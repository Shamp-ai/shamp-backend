"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.processScheduledTestRuns = processScheduledTestRuns;
exports.processRecurringSchedules = processRecurringSchedules;
exports.startScheduledTestRunWorker = startScheduledTestRunWorker;
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const test_model_1 = __importDefault(require("../models/test.model"));
const project_model_1 = __importDefault(require("../models/project.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const testSchedule_model_1 = __importDefault(require("../models/testSchedule.model"));
const test_controller_1 = require("../controllers/test.controller");
const node_cron_1 = __importDefault(require("node-cron"));
const cron_parser_1 = __importDefault(require("cron-parser"));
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
            // Mark as running
            run.status = 'running';
            run.startedAt = new Date();
            await run.save();
            // Fetch test, project, persona
            const test = await test_model_1.default.findById(run.test);
            if (!test)
                throw new Error('Test not found');
            const project = await project_model_1.default.findById(test.project);
            if (!project)
                throw new Error('Project not found');
            const persona = await persona_model_1.default.findById(test.persona);
            if (!persona)
                throw new Error('Persona not found');
            // Run the test (no SSE streaming, just backend logic)
            await (0, test_controller_1.runTestStreamCore)({
                testRun: run,
                test,
                project,
                persona,
                onStreamChunk: async () => { } // No-op for scheduled runs
            });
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
    const schedules = await testSchedule_model_1.default.find({ active: true, nextRun: { $lte: now } });
    for (const schedule of schedules) {
        // Create a new TestRun for this schedule
        await testrun_model_1.default.create({
            test: schedule.test,
            status: 'pending',
            artifacts: [],
            createdBy: schedule.createdBy,
            scheduledFor: now,
            // Optionally link to schedule
            // parentScheduleId: schedule._id,
        });
        // Calculate next run
        const interval = cron_parser_1.default.parseExpression(schedule.recurrenceRule, { currentDate: now });
        schedule.nextRun = interval.next().toDate();
        await schedule.save();
    }
}
// Start the background worker using node-cron (every minute)
function startScheduledTestRunWorker() {
    node_cron_1.default.schedule('* * * * *', async () => {
        await processRecurringSchedules();
        await processScheduledTestRuns();
    });
    console.log('Scheduled test run worker (including recurring) started (runs every minute)');
}
// To use: import and call processScheduledTestRuns() on an interval in your app entry point or a worker process. 
