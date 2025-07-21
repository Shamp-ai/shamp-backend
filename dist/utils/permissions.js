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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getUserWorkspaceRole = getUserWorkspaceRole;
exports.getUserWorkspaces = getUserWorkspaces;
exports.checkWorkspaceAccess = checkWorkspaceAccess;
exports.isWorkspaceOwner = isWorkspaceOwner;
exports.getUserDefaultWorkspace = getUserDefaultWorkspace;
exports.getWorkspaceMembers = getWorkspaceMembers;
exports.getLegacyOwningAdminId = getLegacyOwningAdminId;
exports.checkLegacyAdminGroupAccess = checkLegacyAdminGroupAccess;
exports.getWorkspaceProjects = getWorkspaceProjects;
exports.getWorkspacePersonas = getWorkspacePersonas;
exports.getWorkspaceTests = getWorkspaceTests;
exports.getWorkspaceBatchPersonas = getWorkspaceBatchPersonas;
exports.getWorkspaceBatchTests = getWorkspaceBatchTests;
exports.checkTestScheduleWorkspaceAccess = checkTestScheduleWorkspaceAccess;
exports.checkTestRunWorkspaceAccess = checkTestRunWorkspaceAccess;
const user_model_1 = __importDefault(require("../models/user.model"));
const workspace_model_1 = __importDefault(require("../models/workspace.model"));
const workspaceMembership_model_1 = __importDefault(require("../models/workspaceMembership.model"));
/**
 * Get a user's role within a specific workspace
 * Returns null if user has no access to the workspace
 */
async function getUserWorkspaceRole(userId, workspaceId) {
    const membership = await workspaceMembership_model_1.default.findOne({
        user: userId,
        workspace: workspaceId,
        isActive: true
    });
    return membership?.role || null;
}
/**
 * Get all workspaces a user belongs to with their roles
 */
async function getUserWorkspaces(userId) {
    const memberships = await workspaceMembership_model_1.default.find({
        user: userId,
        isActive: true
    }).populate('workspace');
    return memberships.map(membership => ({
        workspace: membership.workspace,
        role: membership.role,
        isOwner: membership.workspace.ownerId?.toString() === userId
    }));
}
/**
 * Check if a user has access to a workspace with an optional required role
 * If requiredRole is provided, checks if user has that role or higher
 * Role hierarchy: admin > member
 */
async function checkWorkspaceAccess(userId, workspaceId, requiredRole) {
    const userRole = await getUserWorkspaceRole(userId, workspaceId);
    if (!userRole)
        return false;
    if (!requiredRole)
        return true;
    // Role hierarchy check
    if (requiredRole === 'member')
        return true; // Both admin and member satisfy member requirement
    if (requiredRole === 'admin')
        return userRole === 'admin';
    return false;
}
/**
 * Check if a user is the owner of a workspace
 */
async function isWorkspaceOwner(userId, workspaceId) {
    const workspace = await workspace_model_1.default.findById(workspaceId);
    return workspace?.ownerId?.toString() === userId;
}
/**
 * Get the workspace context for a user (their default workspace or first available)
 * This is used when no specific workspace is provided in the request
 */
async function getUserDefaultWorkspace(userId) {
    const user = await user_model_1.default.findById(userId);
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
async function getWorkspaceMembers(workspaceId) {
    const memberships = await workspaceMembership_model_1.default.find({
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
async function getLegacyOwningAdminId(createdBy) {
    // For backward compatibility during migration
    if (!createdBy.invitedBy) {
        return createdBy._id.toString();
    }
    else {
        return createdBy.invitedBy.toString();
    }
}
/**
 * Check access using legacy admin group logic
 * @deprecated Use checkWorkspaceAccess instead
 */
async function checkLegacyAdminGroupAccess(requestingUserId, resourceCreatedBy) {
    const requestingUser = await user_model_1.default.findById(requestingUserId);
    if (!requestingUser)
        return false;
    const owningAdminId = await getLegacyOwningAdminId(resourceCreatedBy);
    if (!requestingUser.invitedBy) {
        // Requester is admin
        return requestingUser._id.toString() === owningAdminId;
    }
    else {
        // Requester is member
        return requestingUser.invitedBy.toString() === owningAdminId;
    }
}
/**
 * Get all projects that belong to a workspace
 */
async function getWorkspaceProjects(workspaceId) {
    const Project = (await Promise.resolve().then(() => __importStar(require('../models/project.model')))).default;
    // Get all projects created in this workspace
    const projects = await Project.find({
        workspace: workspaceId
    }).populate('createdBy');
    return projects;
}
/**
 * Get all personas that belong to a workspace
 */
async function getWorkspacePersonas(workspaceId) {
    const Persona = (await Promise.resolve().then(() => __importStar(require('../models/persona.model')))).default;
    // --- New approach: prefer direct workspace linkage ---
    const direct = await Persona.find({ workspace: workspaceId }).populate('createdBy');
    // For legacy personas without workspace field, fall back to creator membership
    const legacyNeeded = await Persona.countDocuments({ workspace: { $exists: false } });
    if (!legacyNeeded)
        return direct;
    // Get all users who are members of this workspace
    const memberships = await workspaceMembership_model_1.default.find({
        workspace: workspaceId,
        isActive: true,
    }).populate('user');
    const userIds = memberships.map((m) => m.user._id);
    const legacy = await Persona.find({
        workspace: { $exists: false },
        createdBy: { $in: userIds },
    }).populate('createdBy');
    return [...direct, ...legacy];
}
/**
 * Get all tests that belong to a workspace
 */
async function getWorkspaceTests(workspaceId) {
    const Test = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
    // Get all tests created in this workspace
    const tests = await Test.find({
        workspace: workspaceId
    }).populate('createdBy');
    return tests;
}
/**
 * Get all batch personas that belong to a workspace
 */
async function getWorkspaceBatchPersonas(workspaceId) {
    const BatchPersona = (await Promise.resolve().then(() => __importStar(require('../models/batchPersona.model')))).default;
    // Prefer documents that explicitly store workspace reference
    const direct = await BatchPersona.find({ workspace: workspaceId }).populate('createdBy');
    // Legacy fallback using creator membership
    const legacyNeeded = await BatchPersona.countDocuments({ workspace: { $exists: false } });
    if (!legacyNeeded)
        return direct;
    const memberships = await workspaceMembership_model_1.default.find({ workspace: workspaceId, isActive: true }).populate('user');
    const userIds = memberships.map((m) => m.user._id);
    const legacy = await BatchPersona.find({ workspace: { $exists: false }, createdBy: { $in: userIds } }).populate('createdBy');
    return [...direct, ...legacy];
}
/**
 * Get all batch tests that belong to a workspace
 */
async function getWorkspaceBatchTests(workspaceId) {
    const BatchTest = (await Promise.resolve().then(() => __importStar(require('../models/batchTest.model')))).default;
    // New method: prefer direct workspace linkage
    const direct = await BatchTest.find({ workspace: workspaceId })
        .populate('project')
        .populate('test')
        .populate('batchPersona')
        .sort({ updatedAt: -1, createdAt: -1 });
    // If every doc now has workspace field, return early
    const legacyNeeded = await BatchTest.countDocuments({ workspace: { $exists: false } });
    if (!legacyNeeded)
        return direct;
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
async function checkTestScheduleWorkspaceAccess(testId, workspaceId) {
    const Test = (await Promise.resolve().then(() => __importStar(require('../models/test.model')))).default;
    const test = await Test.findById(testId).populate('createdBy');
    if (!test)
        return false;
    const creator = test.createdBy;
    return await checkWorkspaceAccess(creator._id.toString(), workspaceId);
}
/**
 * Check if a user has workspace access to a test run
 * Uses the new workspace field when available, falls back to legacy creator membership when missing
 */
async function checkTestRunWorkspaceAccess(testRunId, workspaceId) {
    const TestRun = (await Promise.resolve().then(() => __importStar(require('../models/testrun.model')))).default;
    const testRun = await TestRun.findById(testRunId).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!testRun)
        return false;
    // Prefer direct workspace link when present (new rows)
    if (testRun.workspace) {
        return String(testRun.workspace) === String(workspaceId);
    }
    // Legacy fallback – derive workspace from the test creator
    if (!testRun.test)
        return false;
    const creator = testRun.test.createdBy;
    return await checkWorkspaceAccess(creator._id.toString(), workspaceId);
}
