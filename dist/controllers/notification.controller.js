"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.markNotificationAsRead = exports.clearAllNotifications = exports.markAllNotificationsAsRead = exports.getNotifications = void 0;
const notification_model_1 = __importDefault(require("../models/notification.model"));
const permissions_1 = require("../utils/permissions");
const errors_1 = require("../utils/errors");
// Get notifications (all workspaces or specific)
const getNotifications = async (req, res) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        // Determine target workspaces
        const workspaceParam = req.query.workspace || req.headers['x-workspace-id'];
        let workspaceIds = [];
        if (workspaceParam && workspaceParam !== 'all') {
            // Specific workspace requested – validate access
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), workspaceParam);
            if (!hasAccess)
                return res.status(403).json({ error: 'Forbidden' });
            workspaceIds = [workspaceParam];
        }
        else {
            // No explicit param – use current workspace context (req.workspaceId)
            if (req.workspaceId) {
                workspaceIds = [req.workspaceId];
            }
            else {
                // Fallback to all memberships (shouldn’t normally happen)
                const memberships = await (0, permissions_1.getUserWorkspaces)(req.user._id.toString());
                workspaceIds = memberships.map(m => m.workspace._id.toString());
            }
        }
        // Return notifications for the resolved workspace set (creator-agnostic)
        const filter = { workspace: { $in: workspaceIds } };
        const notifications = await notification_model_1.default.find(filter).sort({ createdAt: -1 });
        res.json(notifications);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch notifications');
    }
};
exports.getNotifications = getNotifications;
// Mark all notifications as read (for workspace or all)
const markAllNotificationsAsRead = async (req, res) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const workspaceParam = req.query.workspace || req.headers['x-workspace-id'];
        let workspaceIds = [];
        if (workspaceParam && workspaceParam !== 'all') {
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), workspaceParam);
            if (!hasAccess)
                return res.status(403).json({ error: 'Forbidden' });
            workspaceIds = [workspaceParam];
        }
        else {
            const memberships = await (0, permissions_1.getUserWorkspaces)(req.user._id.toString());
            workspaceIds = memberships.map(m => m.workspace._id.toString());
        }
        // Update only notifications belonging to the current user within the selected workspace scope
        const filter = { user: req.user._id, read: false };
        if (workspaceParam && workspaceParam !== 'all') {
            filter.workspace = workspaceParam;
        }
        else {
            filter.workspace = { $in: workspaceIds };
        }
        const result = await notification_model_1.default.updateMany(filter, { $set: { read: true } });
        const io = req.app.get('io');
        if (io) {
            workspaceIds.forEach(id => io.emit('notifications:markAllRead', { workspace: id }));
        }
        res.json({ message: 'All notifications marked as read', modifiedCount: result.modifiedCount });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to mark all notifications as read');
    }
};
exports.markAllNotificationsAsRead = markAllNotificationsAsRead;
// Clear notifications
const clearAllNotifications = async (req, res) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const workspaceParam = req.query.workspace || req.headers['x-workspace-id'];
        let workspaceIds = [];
        if (workspaceParam && workspaceParam !== 'all') {
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), workspaceParam);
            if (!hasAccess)
                return res.status(403).json({ error: 'Forbidden' });
            workspaceIds = [workspaceParam];
        }
        else {
            const memberships = await (0, permissions_1.getUserWorkspaces)(req.user._id.toString());
            workspaceIds = memberships.map(m => m.workspace._id.toString());
        }
        const delFilter = { user: req.user._id };
        if (workspaceParam && workspaceParam !== 'all') {
            delFilter.workspace = workspaceParam;
        }
        else {
            delFilter.workspace = { $in: workspaceIds };
        }
        const result = await notification_model_1.default.deleteMany(delFilter);
        const io = req.app.get('io');
        if (io) {
            workspaceIds.forEach(id => io.emit('notifications:cleared', { workspace: id }));
        }
        res.json({ message: 'All notifications cleared', deletedCount: result.deletedCount });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to clear all notifications');
    }
};
exports.clearAllNotifications = clearAllNotifications;
// Mark a single notification as read
const markNotificationAsRead = async (req, res) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated' });
        }
        const { id } = req.params;
        if (!id) {
            return res.status(400).json({ error: 'Notification id required' });
        }
        const notif = await notification_model_1.default.findById(id);
        if (!notif)
            return res.status(404).json({ error: 'Notification not found' });
        // Ensure the notification belongs to the requesting user
        if (notif.user.toString() !== req.user._id.toString()) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        // Verify the user has access to the notification's workspace
        if (notif.workspace) {
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(req.user._id.toString(), notif.workspace.toString());
            if (!hasAccess)
                return res.status(403).json({ error: 'Forbidden' });
        }
        if (!notif.read) {
            notif.read = true;
            await notif.save();
        }
        // Emit socket event so other sessions can update in real-time
        const io = req.app.get('io');
        if (io) {
            io.emit('notification:read', { id: notif._id.toString(), workspace: notif.workspace?.toString() });
        }
        res.json(notif);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to mark notification as read');
    }
};
exports.markNotificationAsRead = markNotificationAsRead;
