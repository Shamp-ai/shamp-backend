#!/usr/bin/env ts-node
"use strict";
// @ts-nocheck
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
/**
 * Migration: Back-fill `workspace` on existing Notification documents.
 *
 * New notifications already include `workspace`, but legacy rows do not. This
 * script inspects each notification missing the field and attempts to resolve
 * the workspace via the referenced entity:
 *   • testRunStopped   → TestRun.workspace
 *   • batchTestCompleted → BatchTest.workspace
 *   • scheduleRunUpcoming → TestSchedule.workspace
 *
 * Usage:
 *   MONGODB_URI="mongodb+srv://…" ts-node src/scripts/migrate-add-workspace-to-notifications.ts
 */
const mongoose_1 = __importDefault(require("mongoose"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
async function run() {
    const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;
    if (!mongoUri) {
        console.error('❌  Missing Mongo connection string (MONGODB_URI / MONGO_URI / DATABASE_URL)');
        process.exit(1);
    }
    await mongoose_1.default.connect(mongoUri);
    console.log('Connected to MongoDB');
    const Notification = (await Promise.resolve().then(() => __importStar(require('../models/notification.model')))).default;
    const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
    const BatchTest = (await Promise.resolve().then(() => __importStar(require('../models/batchTest.model')))).default;
    const TestSchedule = (await Promise.resolve().then(() => __importStar(require('../models/testSchedule.model')))).default;
    const cursor = Notification.find({ $or: [{ workspace: { $exists: false } }, { workspace: null }] }).cursor();
    let processed = 0;
    let updated = 0;
    for (let doc = await cursor.next(); doc != null; doc = await cursor.next()) {
        processed++;
        const { type, data } = doc;
        try {
            let workspaceId;
            switch (type) {
                case 'testRunStopped': {
                    const runId = data?.testRunId;
                    if (runId) {
                        const run = await TestRun.findById(runId).select('workspace');
                        workspaceId = run?.workspace;
                    }
                    break;
                }
                case 'batchTestCompleted': {
                    const batchId = data?.batchTestId;
                    if (batchId) {
                        const batch = await BatchTest.findById(batchId).select('workspace');
                        workspaceId = batch?.workspace;
                    }
                    break;
                }
                case 'scheduleRunUpcoming': {
                    const schedId = data?.scheduleId;
                    if (schedId) {
                        const sched = await TestSchedule.findById(schedId).select('workspace');
                        workspaceId = sched?.workspace;
                    }
                    break;
                }
                default:
                    break;
            }
            if (!workspaceId) {
                // Fallback: use the recipient user's defaultWorkspace
                try {
                    const User = (await Promise.resolve().then(() => __importStar(require('../models/user.model')))).default;
                    const user = await User.findById(doc.user).select('defaultWorkspace');
                    if (user?.defaultWorkspace) {
                        workspaceId = user.defaultWorkspace;
                    }
                }
                catch { /* ignore */ }
            }
            if (workspaceId) {
                await Notification.updateOne({ _id: doc._id }, { $set: { workspace: workspaceId } });
                updated++;
            }
            else {
                console.warn(`⚠️  Could not determine workspace for notification ${doc._id}`);
            }
        }
        catch (err) {
            console.error(`Failed to update notification ${doc._id}:`, err);
        }
    }
    console.log(`Processed ${processed} notifications, updated ${updated}.`);
    await mongoose_1.default.disconnect();
    console.log('Migration complete ✅');
}
run().catch((err) => {
    console.error('Migration failed', err);
    process.exit(1);
});
