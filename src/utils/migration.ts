import User from '../models/user.model';
import Workspace from '../models/workspace.model';
import WorkspaceMembership from '../models/workspaceMembership.model';
import WorkspaceSettings from '../models/workspaceSettings.model';
import mongoose from 'mongoose';

/**
 * Migration script to convert from old admin group system to new workspace membership system
 * 
 * This script:
 * 1. Creates a workspace for EVERY user (everyone can be an admin of their own workspace)
 * 2. Migrates workspace settings to the new workspace model
 * 3. Creates workspace memberships: each user is admin of their own workspace
 * 4. Additionally creates member relationships based on old invitedBy relationships
 * 5. Sets default workspaces for all users
 */
export async function migrateToWorkspaceSystem(): Promise<{
  workspacesCreated: number;
  membershipsCreated: number;
  usersUpdated: number;
  errors: string[];
}> {
  const session = await mongoose.startSession();
  const errors: string[] = [];
  let workspacesCreated = 0;
  let membershipsCreated = 0;
  let usersUpdated = 0;

  try {
    await session.withTransaction(async () => {
      console.log('Starting migration to workspace system...');

      // Step 1: Get all users
      const allUsers = await User.find({}).session(session);
      console.log(`Found ${allUsers.length} users to migrate`);

      // Step 2: Create a workspace for EVERY user (everyone gets their own workspace)
      for (const user of allUsers) {
        try {
          // Get existing workspace settings if this user was a root admin
          const existingSettings = await WorkspaceSettings.findOne({ 
            adminId: user._id 
          }).session(session);

          // Create personal workspace for this user
          const workspace = await Workspace.create([{
            name: `${user.firstName} ${user.lastName}'s Workspace`,
            description: `Personal workspace for ${user.email}`,
            ownerId: user._id,
            maxAgentStepsDefault: existingSettings?.maxAgentStepsDefault || 50,
          }], { session });

          workspacesCreated++;
          console.log(`Created workspace for user: ${user.email}`);

          // Step 3: Make every user admin of their own workspace
          await WorkspaceMembership.create([{
            workspace: workspace[0]._id,
            user: user._id,
            role: 'admin',
            invitedBy: null, // They're admin of their own workspace
            joinedAt: (user as any).createdAt || new Date(),
            isActive: true,
          }], { session });

          membershipsCreated++;

          // Step 4: Set this as their default workspace
          user.defaultWorkspace = workspace[0]._id;
          await user.save({ session });
          usersUpdated++;

        } catch (error) {
          errors.push(`Failed to create workspace for user ${user.email}: ${error}`);
        }
      }

      // Step 5: Create ADDITIONAL member relationships based on old invitedBy relationships
      const usersWithInviters = await User.find({ 
        invitedBy: { $ne: null } 
      }).session(session);

      for (const member of usersWithInviters) {
        try {
          // Find the inviter's workspace
          const inviter = await User.findById(member.invitedBy).session(session);
          if (!inviter) {
            errors.push(`Inviter not found for member ${member.email}`);
            continue;
          }

          const inviterWorkspace = await Workspace.findOne({ 
            ownerId: inviter._id 
          }).session(session);

          if (!inviterWorkspace) {
            errors.push(`Inviter workspace not found for ${inviter.email}`);
            continue;
          }

          // Create member relationship in inviter's workspace
          await WorkspaceMembership.create([{
            workspace: inviterWorkspace._id,
            user: member._id,
            role: 'member',
            invitedBy: inviter._id,
            joinedAt: (member as any).createdAt || new Date(),
            isActive: true,
          }], { session });

          membershipsCreated++;

          console.log(`Added ${member.email} as member to ${inviter.email}'s workspace`);

        } catch (error) {
          errors.push(`Failed to create member relationship for ${member.email}: ${error}`);
        }
      }



      console.log('Migration completed successfully!');
    });

  } catch (error) {
    errors.push(`Migration transaction failed: ${error}`);
    throw error;
  } finally {
    await session.endSession();
  }

  return {
    workspacesCreated,
    membershipsCreated,
    usersUpdated,
    errors
  };
}

/**
 * Rollback function to undo the migration (for testing purposes)
 * WARNING: This will delete all workspaces and memberships!
 */
export async function rollbackWorkspaceMigration(): Promise<void> {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      console.log('Rolling back workspace migration...');

      // Clear default workspaces from users
      await User.updateMany(
        {},
        { $unset: { defaultWorkspace: 1 } },
        { session }
      );

      // Delete all workspace memberships
      await WorkspaceMembership.deleteMany({}, { session });

      // Delete all workspaces
      await Workspace.deleteMany({}, { session });

      console.log('Rollback completed!');
    });
  } finally {
    await session.endSession();
  }
}

/**
 * Validation function to check migration integrity
 */
export async function validateMigration(): Promise<{
  isValid: boolean;
  issues: string[];
  stats: {
    totalUsers: number;
    usersWithDefaultWorkspace: number;
    totalWorkspaces: number;
    totalMemberships: number;
    orphanedUsers: number;
  };
}> {
  const issues: string[] = [];

  // Get counts
  const totalUsers = await User.countDocuments();
  const usersWithDefaultWorkspace = await User.countDocuments({
    defaultWorkspace: { $ne: null }
  });
  const totalWorkspaces = await Workspace.countDocuments();
  const totalMemberships = await WorkspaceMembership.countDocuments({ isActive: true });

  // Check for users without default workspace
  const orphanedUsers = await User.countDocuments({
    defaultWorkspace: null
  });

  if (orphanedUsers > 0) {
    issues.push(`${orphanedUsers} users don't have a default workspace`);
  }

  // Check for users without any workspace membership
  const usersWithoutMembership = await User.find({}).lean();
  for (const user of usersWithoutMembership) {
    const membership = await WorkspaceMembership.findOne({
      user: user._id,
      isActive: true
    });
    if (!membership) {
      issues.push(`User ${user.email} has no workspace membership`);
    }
  }

  // Check for workspaces without owners
  const workspacesWithoutOwners = await Workspace.find({}).lean();
  for (const workspace of workspacesWithoutOwners) {
    const ownerMembership = await WorkspaceMembership.findOne({
      workspace: workspace._id,
      user: workspace.ownerId,
      role: 'admin',
      isActive: true
    });
    if (!ownerMembership) {
      issues.push(`Workspace ${workspace.name} owner doesn't have admin membership`);
    }
  }

  return {
    isValid: issues.length === 0,
    issues,
    stats: {
      totalUsers,
      usersWithDefaultWorkspace,
      totalWorkspaces,
      totalMemberships,
      orphanedUsers
    }
  };
}

/**
 * Dry run function to preview what the migration would do
 */
export async function previewMigration(): Promise<{
  allUsers: Array<{email: string, hasInviter: boolean, memberCount: number}>;
  totalUsers: number;
  workspacesToCreate: number;
  membershipsToCreate: number;
}> {
  const allUsers = await User.find({}).lean();
  const totalUsers = allUsers.length;

  const preview = {
    allUsers: [] as Array<{email: string, hasInviter: boolean, memberCount: number}>,
    totalUsers,
    workspacesToCreate: totalUsers, // Every user gets their own workspace
    membershipsToCreate: totalUsers // Every user gets admin of their own workspace
  };

  for (const user of allUsers) {
    const memberCount = await User.countDocuments({ invitedBy: user._id });
    const hasInviter = !!user.invitedBy;
    
    preview.allUsers.push({
      email: user.email,
      hasInviter,
      memberCount
    });

    // If user has inviter, they get an additional member relationship
    if (hasInviter) {
      preview.membershipsToCreate += 1;
    }
  }

  return preview;
} 