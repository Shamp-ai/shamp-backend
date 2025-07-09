#!/usr/bin/env ts-node
// @ts-nocheck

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

import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

async function run() {
  const mongoUri =
    process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL;
  if (!mongoUri) {
    console.error('❌  Missing Mongo connection string (MONGODB_URI / MONGO_URI / DATABASE_URL)');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');

  const Notification = (await import('../models/notification.model')).default;
  const TestRun = (await import('../models/testrun.model')).default;
  const BatchTest = (await import('../models/batchTest.model')).default;
  const TestSchedule = (await import('../models/testSchedule.model')).default;

  const cursor = Notification.find({ $or: [{ workspace: { $exists: false } }, { workspace: null }] }).cursor();

  let processed = 0;
  let updated = 0;
  for (let doc = await cursor.next(); doc != null; doc = await cursor.next()) {
    processed++;
    const { type, data } = doc as any;
    try {
      let workspaceId: mongoose.Types.ObjectId | undefined;
      switch (type) {
        case 'testRunStopped': {
          const runId = data?.testRunId;
          if (runId) {
            const run = await TestRun.findById(runId).select('workspace');
            workspaceId = run?.workspace as any;
          }
          break;
        }
        case 'batchTestCompleted': {
          const batchId = data?.batchTestId;
          if (batchId) {
            const batch = await BatchTest.findById(batchId).select('workspace');
            workspaceId = batch?.workspace as any;
          }
          break;
        }
        case 'scheduleRunUpcoming': {
          const schedId = data?.scheduleId;
          if (schedId) {
            const sched = await TestSchedule.findById(schedId).select('workspace');
            workspaceId = sched?.workspace as any;
          }
          break;
        }
        default:
          break;
      }
      if (!workspaceId) {
        // Fallback: use the recipient user's defaultWorkspace
        try {
          const User = (await import('../models/user.model')).default;
          const user = await User.findById(doc.user).select('defaultWorkspace');
          if (user?.defaultWorkspace) {
            workspaceId = user.defaultWorkspace as any;
          }
        } catch {/* ignore */}
      }

      if (workspaceId) {
        await Notification.updateOne({ _id: doc._id }, { $set: { workspace: workspaceId } });
        updated++;
      } else {
        console.warn(`⚠️  Could not determine workspace for notification ${doc._id}`);
      }
    } catch (err) {
      console.error(`Failed to update notification ${doc._id}:`, err);
    }
  }

  console.log(`Processed ${processed} notifications, updated ${updated}.`);
  await mongoose.disconnect();
  console.log('Migration complete ✅');
}

run().catch((err) => {
  console.error('Migration failed', err);
  process.exit(1);
}); 