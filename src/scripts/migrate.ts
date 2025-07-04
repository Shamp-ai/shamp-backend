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
  
Examples:
  npm run migrate preview
  npm run migrate migrate
  npm run migrate validate
  npm run migrate rollback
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

async function runMigrations() {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    // Run the new migration
    await migrateProjectsWithWorkspace();
    
    // Add other migrations here as needed
    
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

export { runMigrations, migrateProjectsWithWorkspace };

// Run the script
main(); 