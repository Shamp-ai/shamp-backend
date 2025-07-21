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
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTestRunStoppedNotification = createTestRunStoppedNotification;
exports.createBatchTestCompletedNotification = createBatchTestCompletedNotification;
exports.createScheduleRunUpcomingNotification = createScheduleRunUpcomingNotification;
async function createTestRunStoppedNotification(testRunId) {
    const Notification = (await Promise.resolve().then(() => __importStar(require("../models/notification.model")))).default;
    const TestRun = (await Promise.resolve().then(() => __importStar(require("../models/testrun.model")))).default;
    const run = await TestRun.findById(testRunId)
        .populate({ path: "test", select: "name" })
        .populate({ path: "persona", select: "name avatarUrl" })
        .lean();
    if (!run)
        return;
    // Resolve fields
    const testName = run.test && typeof run.test === "object" && "name" in run.test ? run.test.name : undefined;
    const personaName = run.persona && typeof run.persona === "object" && "name" in run.persona ? run.persona.name : undefined;
    const personaAvatarUrl = run.persona && typeof run.persona === "object" && "avatarUrl" in run.persona ? run.persona.avatarUrl : undefined;
    // Determine recipient (creator/admin)
    const recipient = run.createdBy;
    const created = await Notification.create({
        user: recipient,
        type: "testRunStopped",
        workspace: run.workspace,
        data: {
            testRunId: run._id,
            testName,
            personaName,
            personaAvatarUrl,
            status: run.status,
            browserUseStatus: run.browserUseStatus,
        },
    });
    // Emit real-time event
    const ioGlobal = global.io || null;
    if (ioGlobal) {
        ioGlobal.emit('notification:created', created);
    }
}
async function createBatchTestCompletedNotification(batchTestId) {
    const Notification = (await Promise.resolve().then(() => __importStar(require("../models/notification.model")))).default;
    const BatchTest = (await Promise.resolve().then(() => __importStar(require("../models/batchTest.model")))).default;
    const batch = await BatchTest.findById(batchTestId)
        .populate({ path: "test", select: "name" })
        .populate({ path: "batchPersona", select: "name" })
        .lean();
    if (!batch)
        return;
    const testName = batch.test && typeof batch.test === "object" && "name" in batch.test ? batch.test.name : undefined;
    const batchPersonaName = batch.batchPersona && typeof batch.batchPersona === "object" && "name" in batch.batchPersona ? batch.batchPersona.name : undefined;
    const recipient = batch.createdBy;
    const created = await Notification.create({
        user: recipient,
        type: "batchTestCompleted",
        workspace: batch.workspace,
        data: {
            batchTestId: batch._id,
            testName,
            batchPersonaName,
            status: batch.status,
        },
    });
    const ioGlobal = global.io || null;
    if (ioGlobal) {
        ioGlobal.emit('notification:created', created);
    }
}
async function createScheduleRunUpcomingNotification(scheduleId, runTime) {
    const Notification = (await Promise.resolve().then(() => __importStar(require("../models/notification.model")))).default;
    const TestSchedule = (await Promise.resolve().then(() => __importStar(require("../models/testSchedule.model")))).default;
    const sched = await TestSchedule.findById(scheduleId)
        .populate({ path: "test", select: "name" })
        .populate({ path: "persona", select: "name avatarUrl" })
        .lean();
    if (!sched)
        return;
    // Abort if notification already sent for this schedule instance
    if (sched.upcomingNotified)
        return;
    const testName = sched.test && typeof sched.test === "object" && "name" in sched.test ? sched.test.name : undefined;
    const personaName = sched.persona && typeof sched.persona === "object" && "name" in sched.persona ? sched.persona.name : undefined;
    const personaAvatarUrl = sched.persona && typeof sched.persona === "object" && "avatarUrl" in sched.persona ? sched.persona.avatarUrl : undefined;
    const recipient = sched.createdBy;
    const created = await Notification.create({
        user: recipient,
        type: "scheduleRunUpcoming",
        workspace: sched.workspace,
        data: {
            scheduleId: sched._id,
            runTime,
            testName,
            personaName,
            personaAvatarUrl,
        },
    });
    const ioGlobal = global.io || null;
    if (ioGlobal) {
        ioGlobal.emit('notification:created', created);
    }
    // Mark schedule as notified to prevent duplicates
    try {
        const TestSchedule = (await Promise.resolve().then(() => __importStar(require("../models/testSchedule.model")))).default;
        await TestSchedule.updateOne({ _id: sched._id }, { $set: { upcomingNotified: true } });
    }
    catch { /* ignore */ }
}
