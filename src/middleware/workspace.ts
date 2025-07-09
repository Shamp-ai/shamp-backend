import { Request, Response, NextFunction } from 'express';
import { getUserDefaultWorkspace, checkWorkspaceAccess } from '../utils/permissions';

declare global {
  namespace Express {
    interface Request {
      workspaceId?: string;
    }
  }
}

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
export const extractWorkspaceContext = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user || !req.user._id) {
      return next(); // Let auth middleware handle this
    }

    // Try to get workspace ID from header or query parameter
    let workspaceId = req.headers['x-workspace-id'] as string || req.query.workspace as string;

    // If no workspace provided, use user's default workspace
    if (!workspaceId) {
      const defaultWorkspace = await getUserDefaultWorkspace(req.user._id.toString());
      if (defaultWorkspace) {
        workspaceId = defaultWorkspace;
      }
    }

    // Verify user has access to the requested workspace
    if (workspaceId) {
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), workspaceId);
      if (hasAccess) {
        req.workspaceId = workspaceId;
      } else {
        return res.status(403).json({ 
          error: 'Access denied to the requested workspace' 
        });
      }
    }

    next();
  } catch (error) {
    console.error('Workspace context extraction error:', error);
    return res.status(500).json({ 
      error: 'Failed to extract workspace context' 
    });
  }
};

/**
 * Middleware to require workspace context
 * Use this for endpoints that must have a workspace context
 */
export const requireWorkspaceContext = (req: Request, res: Response, next: NextFunction) => {
  if (!req.workspaceId) {
    return res.status(400).json({ 
      error: 'Workspace context is required for this operation' 
    });
  }
  next();
};

/**
 * Middleware to require admin access to the current workspace
 */
export const requireWorkspaceAdmin = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Authentication and workspace context required' });
    }

    const hasAdminAccess = await checkWorkspaceAccess(
      req.user._id.toString(), 
      req.workspaceId, 
      'admin'
    );

    if (!hasAdminAccess) {
      return res.status(403).json({ 
        error: 'Admin access required for this workspace' 
      });
    }

    next();
  } catch (error) {
    console.error('Workspace admin check error:', error);
    return res.status(500).json({ 
      error: 'Failed to verify workspace admin access' 
    });
  }
}; 