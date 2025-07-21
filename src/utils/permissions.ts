import User from '../models/user.model';
import Workspace from '../models/workspace.model';
import WorkspaceMembership, { WorkspaceRole } from '../models/workspaceMembership.model';

/**
 * Get a user's role within a specific workspace
 * Returns null if user has no access to the workspace
 */
export async function getUserWorkspaceRole(userId: string, workspaceId: string): Promise<WorkspaceRole | null> {
  const membership = await WorkspaceMembership.findOne({
    user: userId,
    workspace: workspaceId,
    isActive: true
  });
  
  return membership?.role || null;
}

/**
 * Get all workspaces a user belongs to with their roles
 */
export async function getUserWorkspaces(userId: string): Promise<Array<{workspace: any, role: WorkspaceRole, isOwner: boolean}>> {
  const memberships = await WorkspaceMembership.find({
    user: userId,
    isActive: true
  }).populate('workspace');

  return memberships.map(membership => ({
    workspace: membership.workspace,
    role: membership.role,
    isOwner: (membership.workspace as any).ownerId?.toString() === userId
  }));
}

/**
 * Check if a user has access to a workspace with an optional required role
 * If requiredRole is provided, checks if user has that role or higher
 * Role hierarchy: admin > member
 */
export async function checkWorkspaceAccess(
  userId: string, 
  workspaceId: string, 
  requiredRole?: WorkspaceRole
): Promise<boolean> {
  const userRole = await getUserWorkspaceRole(userId, workspaceId);
  
  if (!userRole) return false;
  
  if (!requiredRole) return true;
  
  // Role hierarchy check
  if (requiredRole === 'member') return true; // Both admin and member satisfy member requirement
  if (requiredRole === 'admin') return userRole === 'admin';
  
  return false;
}

/**
 * Check if a user is the owner of a workspace
 */
export async function isWorkspaceOwner(userId: string, workspaceId: string): Promise<boolean> {
  const workspace = await Workspace.findById(workspaceId);
  return workspace?.ownerId?.toString() === userId;
}

/**
 * Get the workspace context for a user (their default workspace or first available)
 * This is used when no specific workspace is provided in the request
 */
export async function getUserDefaultWorkspace(userId: string): Promise<string | null> {
  const user = await User.findById(userId);
  
  // If user has a default workspace set, verify they still have access
  if (user?.defaultWorkspace) {
    const hasAccess = await checkWorkspaceAccess(userId, user.defaultWorkspace.toString());
    if (hasAccess) {
      return user.defaultWorkspace.toString();
    }
  }
  
  // Otherwise, get their first available workspace
  const workspaces = await getUserWorkspaces(userId);
  return workspaces.length > 0 ? workspaces[0].workspace._id.toString() : null;
}

/**
 * Get all users in a workspace with their roles
 */
export async function getWorkspaceMembers(workspaceId: string): Promise<Array<{user: any, role: WorkspaceRole, invitedBy: any, joinedAt: Date}>> {
  const memberships = await WorkspaceMembership.find({
    workspace: workspaceId,
    isActive: true
  }).populate('user').populate('invitedBy');

  return memberships.map(membership => ({
    user: membership.user,
    role: membership.role,
    invitedBy: membership.invitedBy,
    joinedAt: membership.joinedAt
  }));
}

/**
 * Legacy helper function to determine the owning admin ID for a resource
 * This function bridges the old admin group logic with the new workspace system
 * @deprecated Use workspace-based permissions instead
 */
export async function getLegacyOwningAdminId(createdBy: any): Promise<string> {
  // For backward compatibility during migration
  if (!createdBy.invitedBy) {
    return createdBy._id.toString();
  } else {
    return createdBy.invitedBy.toString();
  }
}

/**
 * Check access using legacy admin group logic
 * @deprecated Use checkWorkspaceAccess instead
 */
export async function checkLegacyAdminGroupAccess(requestingUserId: string, resourceCreatedBy: any): Promise<boolean> {
  const requestingUser = await User.findById(requestingUserId);
  if (!requestingUser) return false;

  const owningAdminId = await getLegacyOwningAdminId(resourceCreatedBy);
  
  if (!requestingUser.invitedBy) {
    // Requester is admin
    return (requestingUser as any)._id.toString() === owningAdminId;
  } else {
    // Requester is member
    return requestingUser.invitedBy.toString() === owningAdminId;
  }
}

/**
 * Get all projects that belong to a workspace
 */
export async function getWorkspaceProjects(workspaceId: string): Promise<any[]> {
  const Project = (await import('../models/project.model')).default;
  
  // Get all projects created in this workspace
  const projects = await Project.find({
    workspace: workspaceId
  }).populate('createdBy');
  
  return projects;
}

/**
 * Get all personas that belong to a workspace
 */
export async function getWorkspacePersonas(workspaceId: string): Promise<any[]> {
  const Persona = (await import('../models/persona.model')).default;

  // --- New approach: prefer direct workspace linkage ---
  const direct = await Persona.find({ workspace: workspaceId }).populate('createdBy');

  // For legacy personas without workspace field, fall back to creator membership
  const legacyNeeded = await Persona.countDocuments({ workspace: { $exists: false } });
  if (!legacyNeeded) return direct;

  // Get all users who are members of this workspace
  const memberships = await WorkspaceMembership.find({
    workspace: workspaceId,
    isActive: true,
  }).populate('user');

  const userIds = memberships.map((m) => (m.user as any)._id);

  const legacy = await Persona.find({
    workspace: { $exists: false },
    createdBy: { $in: userIds },
  }).populate('createdBy');

  return [...direct, ...legacy];
}

/**
 * Get all tests that belong to a workspace
 */
export async function getWorkspaceTests(workspaceId: string): Promise<any[]> {
  const Test = (await import('../models/test.model')).default;
  
  // Get all tests created in this workspace
  const tests = await Test.find({
    workspace: workspaceId
  }).populate('createdBy');
  
  return tests;
}

/**
 * Get all batch personas that belong to a workspace
 */
export async function getWorkspaceBatchPersonas(workspaceId: string): Promise<any[]> {
  const BatchPersona = (await import('../models/batchPersona.model')).default;

  // Prefer documents that explicitly store workspace reference
  const direct = await BatchPersona.find({ workspace: workspaceId }).populate('createdBy');

  // Legacy fallback using creator membership
  const legacyNeeded = await BatchPersona.countDocuments({ workspace: { $exists: false } });
  if (!legacyNeeded) return direct;

  const memberships = await WorkspaceMembership.find({ workspace: workspaceId, isActive: true }).populate('user');
  const userIds = memberships.map((m) => (m.user as any)._id);
  const legacy = await BatchPersona.find({ workspace: { $exists: false }, createdBy: { $in: userIds } }).populate('createdBy');

  return [...direct, ...legacy];
}

/**
 * Get all batch tests that belong to a workspace
 */
export async function getWorkspaceBatchTests(workspaceId: string): Promise<any[]> {
  const BatchTest = (await import('../models/batchTest.model')).default;

  // New method: prefer direct workspace linkage
  const direct = await BatchTest.find({ workspace: workspaceId })
    .populate('project')
    .populate('test')
    .populate('batchPersona')
    .sort({ updatedAt: -1, createdAt: -1 });

  // If every doc now has workspace field, return early
  const legacyNeeded = await BatchTest.countDocuments({ workspace: { $exists: false } });
  if (!legacyNeeded) return direct;

  // Legacy fallback – determine via project.workspace or project creator membership
  const workspaceProjects = await getWorkspaceProjects(workspaceId);
  const projectIds = workspaceProjects.map((p) => p._id);

  const legacy = await BatchTest.find({ workspace: { $exists: false }, project: { $in: projectIds } })
    .populate('project')
    .populate('test')
    .populate('batchPersona')
    .sort({ updatedAt: -1, createdAt: -1 });

  return [...direct, ...legacy];
}

/**
 * Check if a user has workspace access to a test schedule
 * This validates that the test associated with the schedule belongs to the user's workspace
 */
export async function checkTestScheduleWorkspaceAccess(testId: string, workspaceId: string): Promise<boolean> {
  const Test = (await import('../models/test.model')).default;
  const test = await Test.findById(testId).populate('createdBy');
  if (!test) return false;
  const creator = (test as any).createdBy;
  return await checkWorkspaceAccess(creator._id.toString(), workspaceId);
}

/**
 * Check if a user has workspace access to a test run
 * Uses the new workspace field when available, falls back to legacy creator membership when missing
 */
export async function checkTestRunWorkspaceAccess(testRunId: string, workspaceId: string): Promise<boolean> {
  const TestRun = (await import('../models/testrun.model')).default;
  const testRun = await TestRun.findById(testRunId).populate({ path: 'test', populate: { path: 'createdBy' } });
  if (!testRun) return false;
  // Prefer direct workspace link when present (new rows)
  if (testRun.workspace) {
    return String(testRun.workspace) === String(workspaceId);
  }
  // Legacy fallback – derive workspace from the test creator
  if (!testRun.test) return false;
  const creator = (testRun.test as any).createdBy;
  return await checkWorkspaceAccess(creator._id.toString(), workspaceId);
} 