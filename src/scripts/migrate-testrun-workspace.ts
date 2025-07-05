#!/usr/bin/env node

import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import TestRun from '../models/testrun.model';
import Test from '../models/test.model';
import User from '../models/user.model';
import Workspace from '../models/workspace.model';
import WorkspaceMembership from '../models/workspaceMembership.model';

/**
 * Migration: Populate missing `workspace` field on existing TestRun documents.
 * Logic priority:
 *   1. If the linked Test has a workspace → reuse it.
 *   2. Else derive from the creator's default workspace or first active membership.
 *   3. If no workspace can be determined, the TestRun is left unchanged (logged).
 */
async function migrateTestRunWorkspaces() {
  console.log('Starting migration to add workspace field to existing test runs...');

  const runsWithoutWs = await TestRun.find({ $or: [ { workspace: { $exists: false } }, { workspace: null } ] });
  console.log(`Found ${runsWithoutWs.length} test runs without workspace field`);

  let updated = 0;
  let skipped = 0;

  for (const run of runsWithoutWs) {
    try {
      // 1️⃣ Attempt via linked Test
      let workspaceId: any = null;
      if (run.test) {
        const test = await Test.findById(run.test);
        if (test && (test as any).workspace) {
          workspaceId = (test as any).workspace;
        }
      }

      // 2️⃣ Fallback to creator memberships
      if (!workspaceId && run.createdBy) {
        const creator = await User.findById(run.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            workspaceId = membership ? membership.workspace : null;
          }
          // As final resort, create a personal workspace (rare legacy case)
          if (!workspaceId) {
            const ws = await Workspace.create({
              name: `${creator.firstName || creator.email}'s Workspace`,
              ownerId: creator._id,
              maxAgentStepsDefault: 50,
            });
            await WorkspaceMembership.create({ workspace: ws._id, user: creator._id, role: 'admin', isActive: true });
            await User.updateOne({ _id: creator._id }, { $set: { defaultWorkspace: ws._id } });
            workspaceId = ws._id;
            console.log(`  Created fallback workspace for user ${creator.email}`);
          }
        }
      }

      if (workspaceId) {
        await TestRun.updateOne({ _id: run._id }, { $set: { workspace: workspaceId } });
        console.log(`✅ Updated TestRun ${run._id} -> workspace ${workspaceId}`);
        updated++;
      } else {
        console.log(`⚠️  Skipped TestRun ${run._id} – unable to determine workspace`);
        skipped++;
      }
    } catch (err) {
      console.error(`❌ Error migrating TestRun ${run._id}:`, err);
      skipped++;
    }
  }

  console.log(`\nMigration finished. Updated: ${updated}, Skipped: ${skipped}`);
}

async function main() {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/shamp');
    console.log('Connected to MongoDB');

    await migrateTestRunWorkspaces();
  } catch (err) {
    console.error('Migration failed:', err);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
}

if (require.main === module) {
  main().catch(console.error);
}

export default migrateTestRunWorkspaces; 