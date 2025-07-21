"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireWorkspaceAuth = exports.requireAuth = void 0;
exports.extractBearerToken = extractBearerToken;
const user_model_1 = __importDefault(require("../models/user.model"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const permissions_1 = require("../utils/permissions");
const requireAuth = async (req, res, next) => {
    // Attempt to locate JWT in Authorization header or auth cookie
    const authHeader = req.headers.authorization;
    let token;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        token = authHeader.substring(7);
    }
    else if (req.cookies && typeof req.cookies.auth === 'string') {
        token = req.cookies.auth;
    }
    if (!token) {
        return res.status(401).json({ error: "Invalid or expired token" });
    }
    try {
        const payload = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        // Find the user in your DB
        const user = await user_model_1.default.findById(payload.userId);
        if (!user)
            return res.status(401).json({ error: "User not found" });
        req.user = { _id: user._id.toString(), invitedBy: user.invitedBy };
        // Extract workspace context (optional - will be set to user's default if not provided)
        const workspaceId = req.headers['x-workspace-id'] || req.query.workspace;
        if (workspaceId) {
            // Verify user has access to this workspace
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(user._id.toString(), workspaceId);
            if (!hasAccess) {
                return res.status(403).json({ error: "Access denied to workspace" });
            }
            req.workspaceId = workspaceId;
        }
        else {
            // Use user's default workspace
            const defaultWorkspace = await (0, permissions_1.getUserDefaultWorkspace)(user._id.toString());
            if (defaultWorkspace) {
                req.workspaceId = defaultWorkspace;
            }
        }
        return next();
    }
    catch (err) {
        console.error('JWT verification error:', err);
        return res.status(401).json({ error: "Invalid or expired token" });
    }
};
exports.requireAuth = requireAuth;
function extractBearerToken(req, res, next) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
        req.token = authHeader.substring(7); // Remove "Bearer "
    }
    next();
}
/**
 * Middleware that requires authentication AND workspace context
 * Use this for endpoints that operate within a specific workspace
 */
const requireWorkspaceAuth = async (req, res, next) => {
    // First run standard auth
    await (0, exports.requireAuth)(req, res, (err) => {
        if (err)
            return next(err);
        // Ensure workspace context is available
        if (!req.workspaceId) {
            return res.status(400).json({
                error: "Workspace context required. Provide workspace ID via X-Workspace-Id header or workspace query parameter."
            });
        }
        next();
    });
};
exports.requireWorkspaceAuth = requireWorkspaceAuth;
