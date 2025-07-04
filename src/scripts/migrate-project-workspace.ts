#!/usr/bin/env node

import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../lib/mongo';
import User from '../models/user.model';
import Project from '../models/project.model';
import Workspace from '../models/workspace.model';
import WorkspaceMembership from '../models/workspaceMembership.model';

// Migration to add workspace field to existing projects
async function migrateProjectsWithWorkspace() {
  console.log('Starting migration to add workspace field to existing projects...');
  
  // Find all projects that don't have a workspace field
  const projectsWithoutWorkspace = await Project.find({ workspace: { $exists: false } });
  
  console.log(`Found ${projectsWithoutWorkspace.length} projects without workspace field`);
  
  if (projectsWithoutWorkspace.length === 0) {
    console.log('No projects need migration. All projects already have workspace field.');
    return;
  }
  
  for (const project of projectsWithoutWorkspace) {
    try {
      // Get the project creator
      const creator = await User.findById(project.createdBy);
      if (!creator) {
        console.log(`Skipping project ${project._id} - creator not found`);
        continue;
      }
      
      console.log(`Processing project "${project.name}" created by ${creator.email}`);
      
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
          console.log(`  Found workspace via membership: ${workspaceId}`);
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
            
            // Update user's default workspace
            await User.updateOne(
              { _id: creator._id },
              { $set: { defaultWorkspace: workspace._id } }
            );
            
            console.log(`  Created default workspace "${workspace.name}" for user ${creator.email}`);
          } else {
            console.log(`  Found existing workspace: ${workspace.name}`);
          }
          
          workspaceId = workspace._id;
        }
      } else {
        console.log(`  Using user's default workspace: ${workspaceId}`);
      }
      
      if (workspaceId) {
        // Update the project with the workspace
        await Project.updateOne(
          { _id: project._id },
          { $set: { workspace: workspaceId } }
        );
        
        console.log(`  ✅ Updated project "${project.name}" with workspace ${workspaceId}`);
      } else {
        console.log(`  ❌ Could not determine workspace for project "${project.name}" (creator: ${creator.email})`);
      }
    } catch (error) {
      console.error(`  ❌ Error migrating project ${project._id}:`, error);
    }
  }
  
  console.log('\nMigration completed!');
  
  // Verify migration
  const remainingProjects = await Project.find({ workspace: { $exists: false } });
  console.log(`\nVerification: ${remainingProjects.length} projects still without workspace field`);
  
  if (remainingProjects.length > 0) {
    console.log('Projects still missing workspace:');
    for (const project of remainingProjects) {
      console.log(`  - ${project.name} (${project._id})`);
    }
  } else {
    console.log('✅ All projects now have workspace field!');
  }
}

async function main() {
  try {
    await connectDB();
    console.log('Connected to MongoDB');

    await migrateProjectsWithWorkspace();
    
    console.log('\nMigration completed successfully');
  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    await mongoose.connection.close();
    console.log('Database connection closed');
  }
}

// Run the migration
main().catch(console.error);
