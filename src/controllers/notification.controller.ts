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

    const notifications = await Notification.find(filter).sort({ createdAt: -1 });

    res.json(notifications);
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

    // Ensure the notification belongs to the requesting user
    if (notif.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Verify the user has access to the notification's workspace
    if (notif.workspace) {
      const hasAccess = await checkWorkspaceAccess(req.user._id.toString(), notif.workspace.toString());
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden' });
    }

    if (!notif.read) {
      notif.read = true;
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