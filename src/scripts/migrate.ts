#!/usr/bin/env node

import dotenv from 'dotenv';
dotenv.config();

import { connectDB } from '../lib/mongo';
import { 
  migrateToWorkspaceSystem, 
  rollbackWorkspaceMigration, 
  validateMigration, 
  previewMigration 
} from '../utils/migration';
import mongoose from 'mongoose';
import User from '../models/user.model';
import Project from '../models/project.model';
import Test from '../models/test.model';
import TestRun from '../models/testrun.model';
import Persona from '../models/persona.model';
import BatchPersona from '../models/batchPersona.model';
import BatchTest from '../models/batchTest.model';
import Workspace from '../models/workspace.model';
import WorkspaceMembership from '../models/workspaceMembership.model';
import WorkspaceSettings from '../models/workspaceSettings.model';
import RunIssues from '../models/issue.model';
import Notification from '../models/notification.model';
import TestSchedule from '../models/testSchedule.model';

async function main() {
  const command = process.argv[2];
  
  if (!command) {
    console.log(`
Usage: npm run migrate <command>

Commands:
  preview    - Show what the migration would do (dry run)
  migrate    - Run the actual migration
  validate   - Check migration integrity
  rollback   - Undo the migration (WARNING: destructive!)
  personas   - Migrate personas
  batchpersonas - Migrate batch personas
  batchtests - Migrate batch tests
  issues     - Migrate issues
  notifications - Migrate notifications
  testschedules - Migrate test schedules
  
Examples:
  npm run migrate preview
  npm run migrate migrate
  npm run migrate validate
  npm run migrate rollback
  npm run migrate personas
  npm run migrate batchpersonas
  npm run migrate batchtests
  npm run migrate issues
  npm run migrate notifications
  npm run migrate testschedules
    `);
    process.exit(1);
  }

  try {
    await connectDB();
    console.log('Connected to MongoDB');

    switch (command) {
      case 'preview':
        await runPreview();
        break;
      
      case 'migrate':
        await runMigration();
        break;
      
      case 'validate':
        await runValidation();
        break;
      
      case 'rollback':
        await runRollback();
        break;
      
      case 'personas':
        await connectDB();
        await migratePersonasWithWorkspace();
        break;
      
      case 'batchpersonas':
        await connectDB();
        await migrateBatchPersonasWithWorkspace();
        break;
      
      case 'batchtests':
        await connectDB();
        await migrateBatchTestsWithWorkspace();
        break;
      
      case 'issues':
        await connectDB();
        await migrateIssuesWithWorkspace();
        break;
      
      case 'notifications':
        await connectDB();
        await migrateNotificationsWithWorkspace();
        break;
      
      case 'testschedules':
        await connectDB();
        await migrateTestSchedulesWithWorkspace();
        break;
      
      default:
        console.error(`Unknown command: ${command}`);
        process.exit(1);
    }

  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

async function runPreview() {
  console.log('\n=== MIGRATION PREVIEW ===\n');
  
  const preview = await previewMigration();
  
  console.log(`Total users in system: ${preview.totalUsers}`);
  console.log(`Workspaces to create: ${preview.workspacesToCreate} (one per user)`);
  console.log(`Memberships to create: ${preview.membershipsToCreate}`);
  console.log('\nAll users and their details:');
  
  preview.allUsers.forEach((user: { email: string; hasInviter: boolean; memberCount: number }) => {
    const inviterStatus = user.hasInviter ? 'has inviter' : 'no inviter';
    console.log(`  - ${user.email} (${inviterStatus}, ${user.memberCount} members)`);
  });
  
  console.log('\nThis is a dry run - no changes were made.');
  console.log('\nNote: Every user will get their own workspace + admin membership.');
  console.log('Users with inviters will also get member relationships in their inviter\'s workspace.');
}

async function runMigration() {
  console.log('\n=== RUNNING MIGRATION ===\n');
  
  // Ask for confirmation
  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout
  });
  
  const confirmed = await new Promise<boolean>((resolve) => {
    readline.question('Are you sure you want to run the migration? This will modify your database. (y/N): ', (answer: string) => {
      readline.close();
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
    });
  });
  
  if (!confirmed) {
    console.log('Migration cancelled.');
    return;
  }
  
  const startTime = Date.now();
  const result = await migrateToWorkspaceSystem();
  const endTime = Date.now();
  
  console.log('\n=== MIGRATION COMPLETED ===\n');
  console.log(`Workspaces created: ${result.workspacesCreated}`);
  console.log(`Memberships created: ${result.membershipsCreated}`);
  console.log(`Users updated: ${result.usersUpdated}`);
  console.log(`Time taken: ${(endTime - startTime) / 1000}s`);
  
  if (result.errors.length > 0) {
    console.log('\nErrors encountered:');
    result.errors.forEach(error => console.log(`  - ${error}`));
  } else {
    console.log('\nMigration completed successfully with no errors!');
  }
  
  // Automatically run validation
  console.log('\n=== RUNNING VALIDATION ===\n');
  await runValidation();
}

async function runValidation() {
  const validation = await validateMigration();
  
  console.log('Migration validation results:');
  console.log(`Status: ${validation.isValid ? '✅ VALID' : '❌ INVALID'}`);
  console.log('\nStatistics:');
  console.log(`  Total users: ${validation.stats.totalUsers}`);
  console.log(`  Users with default workspace: ${validation.stats.usersWithDefaultWorkspace}`);
  console.log(`  Total workspaces: ${validation.stats.totalWorkspaces}`);
  console.log(`  Total memberships: ${validation.stats.totalMemberships}`);
  console.log(`  Orphaned users: ${validation.stats.orphanedUsers}`);
  
  if (validation.issues.length > 0) {
    console.log('\nIssues found:');
    validation.issues.forEach(issue => console.log(`  - ${issue}`));
  } else {
    console.log('\n✅ No issues found!');
  }
}

async function runRollback() {
  console.log('\n=== MIGRATION ROLLBACK ===\n');
  console.log('⚠️  WARNING: This will permanently delete all workspaces and memberships!');
  console.log('⚠️  This action cannot be undone!');
  
  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout
  });
  
  const confirmed = await new Promise<boolean>((resolve) => {
    readline.question('Are you absolutely sure you want to rollback? Type "ROLLBACK" to confirm: ', (answer: string) => {
      readline.close();
      resolve(answer === 'ROLLBACK');
    });
  });
  
  if (!confirmed) {
    console.log('Rollback cancelled.');
    return;
  }
  
  const startTime = Date.now();
  await rollbackWorkspaceMigration();
  const endTime = Date.now();
  
  console.log(`\nRollback completed in ${(endTime - startTime) / 1000}s`);
  console.log('All workspaces and memberships have been deleted.');
  console.log('Users have been restored to their original state.');
}

// Migration to add workspace field to existing projects
async function migrateProjectsWithWorkspace() {
  console.log('Starting migration to add workspace field to existing projects...');
  
  // Find all projects that don't have a workspace field
  const projectsWithoutWorkspace = await Project.find({ workspace: { $exists: false } });
  
  console.log(`Found ${projectsWithoutWorkspace.length} projects without workspace field`);
  
  for (const project of projectsWithoutWorkspace) {
    try {
      // Get the project creator
      const creator = await User.findById(project.createdBy);
      if (!creator) {
        console.log(`Skipping project ${project._id} - creator not found`);
        continue;
      }
      
      // Find the creator's default workspace or first workspace
      let workspaceId = creator.defaultWorkspace;
      
      if (!workspaceId) {
        // Find the first workspace where this user is a member
        const membership = await WorkspaceMembership.findOne({
          user: creator._id,
          isActive: true
        });
        
        if (membership) {
          workspaceId = membership.workspace;
        } else {
          // If no workspace membership found, try to find/create a workspace for this user
          // This handles legacy users who might not have proper workspace setup
          let workspace = await Workspace.findOne({ ownerId: creator._id });
          
          if (!workspace) {
            // Create a default workspace for this user
            workspace = await Workspace.create({
              name: `${creator.firstName}'s Workspace`,
              ownerId: creator._id,
              maxAgentStepsDefault: 50
            });
            
            // Create workspace membership
            await WorkspaceMembership.create({
              workspace: workspace._id,
              user: creator._id,
              role: 'admin',
              isActive: true
            });
            
            console.log(`Created default workspace for user ${creator.email}`);
          }
          
          workspaceId = workspace._id;
        }
      }
      
      if (workspaceId) {
        // Update the project with the workspace
        await Project.updateOne(
          { _id: project._id },
          { $set: { workspace: workspaceId } }
        );
        
        console.log(`Updated project ${project.name} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for project ${project.name} (creator: ${creator.email})`);
      }
    } catch (error) {
      console.error(`Error migrating project ${project._id}:`, error);
    }
  }
  
  console.log('Migration completed!');
}

async function migratePersonasWithWorkspace() {
  console.log('Starting migration to add workspace field to existing personas...');
  const personasWithout = await Persona.find({ workspace: { $exists: false } });
  console.log(`Found ${personasWithout.length} personas without workspace field`);
  for (const persona of personasWithout) {
    try {
      const creator = await User.findById(persona.createdBy);
      if (!creator) continue;
      let workspaceId: any = creator.defaultWorkspace;
      if (!workspaceId) {
        const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
        if (membership) workspaceId = membership.workspace;
      }
      if (!workspaceId) {
        const ws = await Workspace.findOne({ ownerId: creator._id });
        if (ws) workspaceId = ws._id;
      }
      if (workspaceId) {
        await Persona.updateOne({ _id: persona._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated persona ${persona.name} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for persona ${persona.name}`);
      }
    } catch (err) {
      console.error('Error migrating persona', persona._id, err);
    }
  }
  console.log('Persona migration completed');
}

async function migrateBatchPersonasWithWorkspace() {
  console.log('Starting migration to add workspace field to existing batch personas...');
  const batchWithout = await BatchPersona.find({ workspace: { $exists: false } });
  console.log(`Found ${batchWithout.length} batch personas without workspace field`);
  for (const bp of batchWithout) {
    try {
      // Try workspace from first persona if it has one
      let workspaceId: any = null;
      if (Array.isArray(bp.personas) && bp.personas.length) {
        const firstPersona: any = await Persona.findById(bp.personas[0]);
        if (firstPersona && firstPersona.workspace) workspaceId = firstPersona.workspace;
      }
      // Fallback to creator membership
      if (!workspaceId) {
        const creator = await User.findById(bp.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
          if (!workspaceId) {
            const ws = await Workspace.findOne({ ownerId: creator._id });
            if (ws) workspaceId = ws._id;
          }
        }
      }
      if (workspaceId) {
        await BatchPersona.updateOne({ _id: bp._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated batch persona ${bp.name} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for batch persona ${bp._id}`);
      }
    } catch (err) {
      console.error('Error migrating batch persona', bp._id, err);
    }
  }
  console.log('BatchPersona migration completed');
}

async function migrateBatchTestsWithWorkspace() {
  console.log('Starting migration to add workspace field to existing batch tests...');
  const batchTestsWithout = await BatchTest.find({ workspace: { $exists: false } });
  console.log(`Found ${batchTestsWithout.length} batch tests without workspace field`);
  for (const bt of batchTestsWithout) {
    try {
      let workspaceId: any = null;

      // 1. Prefer workspace from project if available
      const project: any = await Project.findById(bt.project);
      if (project && project.workspace) {
        workspaceId = project.workspace;
      }

      // 2. Fallback to project creator's default / membership / owner workspace
      if (!workspaceId && project && project.createdBy) {
        const creator = await User.findById(project.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
          if (!workspaceId) {
            const ws = await Workspace.findOne({ ownerId: creator._id });
            if (ws) workspaceId = ws._id;
          }
        }
      }

      // 3. Final fallback: batch test creator's workspaces
      if (!workspaceId) {
        const creator = await User.findById(bt.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
          if (!workspaceId) {
            const ws = await Workspace.findOne({ ownerId: creator._id });
            if (ws) workspaceId = ws._id;
          }
        }
      }

      if (workspaceId) {
        await BatchTest.updateOne({ _id: bt._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated batch test ${bt._id} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for batch test ${bt._id}`);
      }
    } catch (err) {
      console.error('Error migrating batch test', bt._id, err);
    }
  }
  console.log('BatchTest migration completed');
}

async function migrateIssuesWithWorkspace() {
  console.log('Starting migration to add workspace field to existing issues...');
  const issuesWithout = await RunIssues.find({ workspace: { $exists: false } });
  console.log(`Found ${issuesWithout.length} issues without workspace field`);
  for (const iss of issuesWithout) {
    try {
      let workspaceId: any = null;

      // 1. Try workspace from linked test if available
      if (iss.test) {
        const testDoc: any = await Test.findById(iss.test);
        if (testDoc && testDoc.workspace) workspaceId = testDoc.workspace;
      }

      // 2. Try workspace from linked testRun if available
      if (!workspaceId && iss.testRun) {
        const runDoc: any = await TestRun.findById(iss.testRun);
        if (runDoc && runDoc.workspace) workspaceId = runDoc.workspace;

        // Fallback: if testRun has test, get its test's workspace
        if (!workspaceId && runDoc && runDoc.test) {
          const testDoc: any = await Test.findById(runDoc.test);
          if (testDoc && testDoc.workspace) workspaceId = testDoc.workspace;
        }
      }

      // 3. If still null, attempt via persona -> createdBy membership (unlikely)
      if (!workspaceId && iss.persona) {
        const personaDoc: any = await import('../models/persona.model').then(m=>m.default.findById(iss.persona));
        if (personaDoc && personaDoc.workspace) workspaceId = personaDoc.workspace;
      }

      if (workspaceId) {
        await RunIssues.updateOne({ _id: iss._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated issue ${iss._id} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for issue ${iss._id}`);
      }
    } catch (err) {
      console.error('Error migrating issue', iss._id, err);
    }
  }
  console.log('Issues migration completed');
}

async function migrateNotificationsWithWorkspace() {
  console.log('Starting migration to add workspace field to existing notifications...');
  const notifsWithout = await Notification.find({ workspace: { $exists: false } });
  console.log(`Found ${notifsWithout.length} notifications without workspace field`);

  for (const notif of notifsWithout) {
    try {
      let workspaceId: any = null;

      const data: any = notif.data || {};

      // 1. If data contains testRun -> get its workspace via TestRun
      if (!workspaceId && data.testRun) {
        const runDoc: any = await TestRun.findById(data.testRun);
        if (runDoc && runDoc.workspace) workspaceId = runDoc.workspace;
      }

      // 2. batchTest -> BatchTest.workspace
      if (!workspaceId && data.batchTest) {
        const btDoc: any = await BatchTest.findById(data.batchTest);
        if (btDoc && btDoc.workspace) workspaceId = btDoc.workspace;
      }

      // 3. test -> Test.workspace
      if (!workspaceId && data.test) {
        const testDoc: any = await Test.findById(data.test);
        if (testDoc && testDoc.workspace) workspaceId = testDoc.workspace;
      }

      // 4. testSchedule -> TestSchedule (if model exists)
      if (!workspaceId && data.testSchedule) {
        try {
          const schedDoc: any = await TestSchedule.findById(data.testSchedule);
          if (schedDoc && schedDoc.workspace) workspaceId = schedDoc.workspace;
        } catch {}
      }

      // 5. Fallback: recipient user's default / membership workspace
      if (!workspaceId && notif.user) {
        const recipient = await User.findById(notif.user);
        if (recipient) {
          workspaceId = recipient.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: recipient._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
        }
      }

      if (workspaceId) {
        await Notification.updateOne({ _id: notif._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated notification ${notif._id} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for notification ${notif._id}`);
      }
    } catch (err) {
      console.error('Error migrating notification', notif._id, err);
    }
  }

  console.log('Notifications migration completed');
}

async function migrateTestSchedulesWithWorkspace() {
  console.log('Starting migration to add workspace field to existing test schedules...');
  const schedulesWithout = await TestSchedule.find({ workspace: { $exists: false } });
  console.log(`Found ${schedulesWithout.length} schedules without workspace field`);

  for (const sched of schedulesWithout) {
    try {
      let workspaceId: any = null;

      // 1. From linked test if workspace exists
      const testDoc: any = await Test.findById(sched.test);
      if (testDoc && testDoc.workspace) workspaceId = testDoc.workspace;

      // 2. From test creator memberships if still null
      if (!workspaceId && testDoc && testDoc.createdBy) {
        const creator = await User.findById(testDoc.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
        }
      }

      // 3. Fallback: schedule.createdBy memberships
      if (!workspaceId && sched.createdBy) {
        const creator = await User.findById(sched.createdBy);
        if (creator) {
          workspaceId = creator.defaultWorkspace;
          if (!workspaceId) {
            const membership = await WorkspaceMembership.findOne({ user: creator._id, isActive: true });
            if (membership) workspaceId = membership.workspace;
          }
        }
      }

      if (workspaceId) {
        await TestSchedule.updateOne({ _id: sched._id }, { $set: { workspace: workspaceId } });
        console.log(`Updated schedule ${sched._id} with workspace ${workspaceId}`);
      } else {
        console.log(`Could not determine workspace for schedule ${sched._id}`);
      }
    } catch (err) {
      console.error('Error migrating schedule', sched._id, err);
    }
  }

  console.log('TestSchedule migration completed');
}

async function runMigrations() {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    await migrateProjectsWithWorkspace();
    await migratePersonasWithWorkspace();
    await migrateBatchPersonasWithWorkspace();
    await migrateBatchTestsWithWorkspace();
    await migrateIssuesWithWorkspace();
    await migrateNotificationsWithWorkspace();
    await migrateTestSchedulesWithWorkspace();

    console.log('All migrations completed successfully');
  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    await mongoose.connection.close();
  }
}

// Run migrations if this script is executed directly
if (require.main === module) {
  runMigrations();
}

export { runMigrations, migrateProjectsWithWorkspace, migratePersonasWithWorkspace, migrateBatchPersonasWithWorkspace, migrateBatchTestsWithWorkspace, migrateIssuesWithWorkspace, migrateNotificationsWithWorkspace, migrateTestSchedulesWithWorkspace };

// Run the script
main(); 