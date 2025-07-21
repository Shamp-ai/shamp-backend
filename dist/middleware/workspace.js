"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireWorkspaceAdmin = exports.requireWorkspaceContext = exports.extractWorkspaceContext = void 0;
const permissions_1 = require("../utils/permissions");
/**
 * Middleware to extract workspace context from the request
 *
 * Workspace context can be provided via:
 * 1. X-Workspace-Id header
 * 2. workspace query parameter
 * 3. User's default workspace (fallback)
 *
 * This middleware should be used after authentication middleware
 */
const extractWorkspaceContext = async (req, res, next) => {
    try {
        if (!req.user || !req.user._id) {
            return next(); // Let auth middleware handle this
        }
        // Try to get workspace ID from header or query parameter
        let workspaceId = req.headers['x-workspace-id'] || req.query.workspace;
        // If no workspace provided, use user's default workspace
        if (!workspaceId) {
            const defaultWorkspace = await (0, permissions_1.getUserDefaultWorkspace)(req.user._id.toString());
            if (defaultWorkspace) {
                workspaceId = defaultWorkspace;
            }
        }
        // Verify user has access to the requested workspace
        if (workspaceId) {
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), workspaceId);
            if (hasAccess) {
                req.workspaceId = workspaceId;
            }
            else {
                return res.status(403).json({
                    error: 'Access denied to the requested workspace'
                });
            }
        }
        next();
    }
    catch (error) {
        console.error('Workspace context extraction error:', error);
        return res.status(500).json({
            error: 'Failed to extract workspace context'
        });
    }
};
exports.extractWorkspaceContext = extractWorkspaceContext;
/**
 * Middleware to require workspace context
 * Use this for endpoints that must have a workspace context
 */
const requireWorkspaceContext = (req, res, next) => {
    if (!req.workspaceId) {
        return res.status(400).json({
            error: 'Workspace context is required for this operation'
        });
    }
    next();
};
exports.requireWorkspaceContext = requireWorkspaceContext;
/**
 * Middleware to require admin access to the current workspace
 */
const requireWorkspaceAdmin = async (req, res, next) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Authentication and workspace context required' });
        }
        const hasAdminAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), req.workspaceId, 'admin');
        if (!hasAdminAccess) {
            return res.status(403).json({
                error: 'Admin access required for this workspace'
            });
        }
        next();
    }
    catch (error) {
        console.error('Workspace admin check error:', error);
        return res.status(500).json({
            error: 'Failed to verify workspace admin access'
        });
    }
};
exports.requireWorkspaceAdmin = requireWorkspaceAdmin;
