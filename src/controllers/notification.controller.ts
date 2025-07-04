import { Request, Response } from 'express';
import User from '../models/user.model';
import Notification from '../models/notification.model';
import { getWorkspaceMembers } from "../utils/permissions";

// Get all notifications for the requesting user's workspace
export const getNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Get all users in this workspace
    const workspaceMembers = await getWorkspaceMembers(req.workspaceId);
    const userIds = workspaceMembers.map(member => member.user);

    // Get all notifications for users in this workspace
    const notifications = await Notification.find({
      user: { $in: userIds }
    }).sort({ createdAt: -1 }); // Sort by newest first

    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Mark all notifications as read for the requesting user's workspace
export const markAllNotificationsAsRead = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Get all users in this workspace
    const workspaceMembers = await getWorkspaceMembers(req.workspaceId);
    const userIds = workspaceMembers.map(member => member.user);

    // Mark all notifications as read for users in this workspace
    const result = await Notification.updateMany(
      { user: { $in: userIds }, read: false },
      { $set: { read: true } }
    );

    // Emit real-time event
    const ioGlobal = (global as any).io || null;
    if (ioGlobal) {
      ioGlobal.emit('notifications:markAllRead', { workspace: req.workspaceId });
    }

    res.json({ 
      message: 'All notifications marked as read',
      modifiedCount: result.modifiedCount 
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Clear (delete) all notifications for the requesting user's workspace
export const clearAllNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
    }

    // Get all users in this workspace
    const workspaceMembers = await getWorkspaceMembers(req.workspaceId);
    const userIds = workspaceMembers.map(member => member.user);

    // Delete all notifications for users in this workspace
    const result = await Notification.deleteMany({
      user: { $in: userIds }
    });

    // Emit real-time event
    const ioGlobal = (global as any).io || null;
    if (ioGlobal) {
      ioGlobal.emit('notifications:cleared', { workspace: req.workspaceId });
    }

    res.json({ 
      message: 'All notifications cleared',
      deletedCount: result.deletedCount 
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 