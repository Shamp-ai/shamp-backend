import { Request, Response } from 'express';
import User from '../models/user.model';
import Notification from '../models/notification.model';

// Get all notifications for the requesting user's admin group
export const getNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Determine the admin (owner) id for the requesting user
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Find all users in the same admin group
    const adminGroupUsers = await User.find({
      $or: [
        { _id: adminId }, // The admin themselves
        { invitedBy: adminId } // Members invited by the admin
      ]
    }).select('_id');

    const userIds = adminGroupUsers.map(user => user._id);

    // Get all notifications for users in this admin group
    const notifications = await Notification.find({
      user: { $in: userIds }
    }).sort({ createdAt: -1 }); // Sort by newest first

    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Mark all notifications as read for the requesting user's admin group
export const markAllNotificationsAsRead = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Determine the admin (owner) id for the requesting user
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Find all users in the same admin group
    const adminGroupUsers = await User.find({
      $or: [
        { _id: adminId }, // The admin themselves
        { invitedBy: adminId } // Members invited by the admin
      ]
    }).select('_id');

    const userIds = adminGroupUsers.map(user => user._id);

    // Mark all notifications as read for users in this admin group
    const result = await Notification.updateMany(
      { user: { $in: userIds }, read: false },
      { $set: { read: true } }
    );

    // Emit real-time event
    const ioGlobal = (global as any).io || null;
    if (ioGlobal) {
      ioGlobal.emit('notifications:markAllRead', { adminGroup: adminId });
    }

    res.json({ 
      message: 'All notifications marked as read',
      modifiedCount: result.modifiedCount 
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Clear (delete) all notifications for the requesting user's admin group
export const clearAllNotifications = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Determine the admin (owner) id for the requesting user
    const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();

    // Find all users in the same admin group
    const adminGroupUsers = await User.find({
      $or: [
        { _id: adminId }, // The admin themselves
        { invitedBy: adminId } // Members invited by the admin
      ]
    }).select('_id');

    const userIds = adminGroupUsers.map(user => user._id);

    // Delete all notifications for users in this admin group
    const result = await Notification.deleteMany({
      user: { $in: userIds }
    });

    // Emit real-time event
    const ioGlobal = (global as any).io || null;
    if (ioGlobal) {
      ioGlobal.emit('notifications:cleared', { adminGroup: adminId });
    }

    res.json({ 
      message: 'All notifications cleared',
      deletedCount: result.deletedCount 
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 