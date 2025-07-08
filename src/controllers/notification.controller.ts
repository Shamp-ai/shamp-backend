import { Request, Response } from 'express';
import Notification from '../models/notification.model';
import { getWorkspaceMembers, getUserWorkspaces, checkWorkspaceAccess } from "../utils/permissions";

// Helper to get user IDs for workspace(s)
async function getUserIdsForWorkspaces(workspaceIds: string[]): Promise<string[]> {
  const allMemberIds = new Set<string>();
  for (const wsId of workspaceIds) {
    const members = await getWorkspaceMembers(wsId);
    members.forEach(m => {
      const userField = m.user as any;
      // If populated, extract _id; otherwise use value directly
      const uid = typeof userField === 'object' ? userField._id?.toString() : userField.toString();
      if (uid) allMemberIds.add(uid);
    });
  }
  return Array.from(allMemberIds);
}

// Get notifications (all workspaces or specific)
export const getNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    // Determine target workspaces
    const workspaceParam = (req.query.workspace as string) || req.headers['x-workspace-id'] as string | undefined;

    let workspaceIds: string[] = [];

    if (workspaceParam && workspaceParam !== 'all') {
      // Specific workspace requested – validate access
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), workspaceParam);
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });
      workspaceIds = [workspaceParam];
    } else {
      // All workspaces the user belongs to
      const memberships = await getUserWorkspaces(req.user._id.toString());
      workspaceIds = memberships.map(m => m.workspace._id.toString());
    }

    // Return all notifications for the selected workspace scope (regardless of creator)
    const filter: any = {};
    if (workspaceParam && workspaceParam !== 'all') {
      filter.workspace = workspaceParam;
    } else {
      filter.workspace = { $in: workspaceIds };
    }

    const notifications = await Notification.find(filter).sort({ createdAt: -1 });

    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Mark all notifications as read (for workspace or all)
export const markAllNotificationsAsRead = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const workspaceParam = (req.query.workspace as string) || req.headers['x-workspace-id'] as string | undefined;

    let workspaceIds: string[] = [];
    if (workspaceParam && workspaceParam !== 'all') {
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), workspaceParam);
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });
      workspaceIds = [workspaceParam];
    } else {
      const memberships = await getUserWorkspaces(req.user._id.toString());
      workspaceIds = memberships.map(m => m.workspace._id.toString());
    }

    // Update only notifications belonging to the current user within the selected workspace scope
    const filter: any = { user: req.user._id, read: false };
    if (workspaceParam && workspaceParam !== 'all') {
      filter.workspace = workspaceParam;
    } else {
      filter.workspace = { $in: workspaceIds };
    }

    const result = await Notification.updateMany(filter, { $set: { read: true } });

    const io = req.app.get('io');
    if (io) {
      workspaceIds.forEach(id => io.emit('notifications:markAllRead', { workspace: id }));
    }

    res.json({ message: 'All notifications marked as read', modifiedCount: result.modifiedCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Clear notifications
export const clearAllNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const workspaceParam = (req.query.workspace as string) || req.headers['x-workspace-id'] as string | undefined;
    let workspaceIds: string[] = [];
    if (workspaceParam && workspaceParam !== 'all') {
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), workspaceParam);
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });
      workspaceIds = [workspaceParam];
    } else {
      const memberships = await getUserWorkspaces(req.user._id.toString());
      workspaceIds = memberships.map(m => m.workspace._id.toString());
    }

    const delFilter: any = { user: req.user._id };
    if (workspaceParam && workspaceParam !== 'all') {
      delFilter.workspace = workspaceParam;
    } else {
      delFilter.workspace = { $in: workspaceIds };
    }

    const result = await Notification.deleteMany(delFilter);

    const io = req.app.get('io');
    if (io) {
      workspaceIds.forEach(id => io.emit('notifications:cleared', { workspace: id }));
    }

    res.json({ message: 'All notifications cleared', deletedCount: result.deletedCount });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 