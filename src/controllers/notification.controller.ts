import { Request, Response } from 'express';
import Notification from '../models/notification.model';
import { getUserWorkspaces, checkWorkspaceAccess } from "../utils/permissions";
import { handleUnexpectedError } from "../utils/errors";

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
      // No explicit param – use current workspace context (req.workspaceId)
      if (req.workspaceId) {
        workspaceIds = [req.workspaceId];
      } else {
        // Fallback to all memberships (shouldn’t normally happen)
        const memberships = await getUserWorkspaces(req.user._id.toString());
        workspaceIds = memberships.map(m => m.workspace._id.toString());
      }
    }

    // Return notifications for the resolved workspace set (creator-agnostic)
    const filter: any = { workspace: { $in: workspaceIds } };

    const notifications = await Notification.find(filter).sort({ createdAt: -1 }).lean();
    // For shared notifications, compute read from readBy membership
    const userIdStr = req.user._id.toString();
    const normalized = notifications.map((n: any) => {
      if (Array.isArray(n.readBy) && n.readBy.some((id: any) => id?.toString?.() === userIdStr)) {
        return { ...n, read: true };
      }
      return n;
    });

    res.json(normalized);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to fetch notifications');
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

    // Update notifications within the workspace scope; shared notifications use readBy
    const filter: any = { read: false };
    if (workspaceParam && workspaceParam !== 'all') {
      filter.workspace = workspaceParam;
    } else {
      filter.workspace = { $in: workspaceIds };
    }

    const result = await Notification.updateMany(
      filter,
      { $set: { read: true }, $addToSet: { readBy: req.user._id } }
    );

    const io = req.app.get('io');
    if (io) {
      workspaceIds.forEach(id => io.emit('notifications:markAllRead', { workspace: id }));
    }

    res.json({ message: 'All notifications marked as read', modifiedCount: result.modifiedCount });
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to mark all notifications as read');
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
    handleUnexpectedError(res, err, 'Failed to clear all notifications');
  }
};

// Mark a single notification as read
export const markNotificationAsRead = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ error: 'Notification id required' });
    }

    const notif = await Notification.findById(id);
    if (!notif) return res.status(404).json({ error: 'Notification not found' });

    // For shared notifications allow marking as read if user can access the workspace

    // Verify the user has access to the notification's workspace
    if (notif.workspace) {
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), notif.workspace.toString());
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });
    }

    const already = Array.isArray((notif as any).readBy) && (notif as any).readBy.some((id: any) => id?.toString?.() === req.user!._id.toString());
    if (!notif.read || !already) {
      notif.read = true;
      (notif as any).readBy = Array.isArray((notif as any).readBy) ? (notif as any).readBy : [];
      if (!already) (notif as any).readBy.push(req.user!._id);
      await notif.save();
    }

    // Emit socket event so other sessions can update in real-time
    const io = req.app.get('io');
    if (io) {
      io.emit('notification:read', { id: (notif as any)._id.toString(), workspace: (notif as any).workspace?.toString() });
    }

    res.json(notif);
  } catch (err) {
    handleUnexpectedError(res, err, 'Failed to mark notification as read');
  }
}; 