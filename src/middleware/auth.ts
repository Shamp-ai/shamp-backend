import { Request, Response, NextFunction } from "express";
import { betterAuthService } from "../services/betterAuth.service";
import User from "../models/user.model";
import { fromNodeHeaders } from "better-auth/node";
import jwt from "jsonwebtoken";
import { getUserDefaultWorkspace, checkWorkspaceAccess } from "../utils/permissions";

declare global {
  namespace Express {
    interface Request {
      workspaceId?: string;
    }
  }
}

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  // 1. Check for Bearer JWT
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.substring(7);
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET!);
      // Find the user in your DB
      const user = await User.findById((payload as any).userId);
      if (!user) return res.status(401).json({ error: "User not found" });
      req.user = { _id: (user as any)._id.toString(), invitedBy: user.invitedBy } as any;
      
      // Extract workspace context (optional - will be set to user's default if not provided)
      const workspaceId = req.headers['x-workspace-id'] as string || req.query.workspace as string;
      if (workspaceId) {
        // Verify user has access to this workspace
        const hasAccess = await checkWorkspaceAccess((user as any)._id.toString(), workspaceId);
        if (!hasAccess) {
          return res.status(403).json({ error: "Access denied to workspace" });
        }
        req.workspaceId = workspaceId;
      } else {
        // Use user's default workspace
        const defaultWorkspace = await getUserDefaultWorkspace((user as any)._id.toString());
        if (defaultWorkspace) {
          req.workspaceId = defaultWorkspace;
        }
      }
      
      return next();
    } catch (err) {
      console.error('JWT verification error:', err);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  }
  // No valid JWT found
  return res.status(401).json({ error: "Invalid or expired token" });
};

export function extractBearerToken(req: Request, res: Response, next: NextFunction) {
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
export const requireWorkspaceAuth = async (req: Request, res: Response, next: NextFunction) => {
  // First run standard auth
  await requireAuth(req, res, (err) => {
    if (err) return next(err);
    
    // Ensure workspace context is available
    if (!req.workspaceId) {
      return res.status(400).json({ 
        error: "Workspace context required. Provide workspace ID via X-Workspace-Id header or workspace query parameter." 
      });
    }
    
    next();
  });
}; 