import { Router } from 'express';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
import { 
  getNotifications, 
  markAllNotificationsAsRead, 
  clearAllNotifications 
} from '../controllers/notification.controller';

const router = Router();

// GET /api/notifications - Get all notifications for workspace (requires workspace context)
// If a specific workspace is desired, pass ?workspace=ID or X-Workspace-Id header; otherwise returns all.
router.get('/', requireAuth, getNotifications);

// PUT /api/notifications/mark-all-read - Mark all notifications as read for workspace (requires workspace context)
router.put('/mark-all-read', requireAuth, markAllNotificationsAsRead);

// DELETE /api/notifications/clear-all - Clear (delete) all notifications for workspace (requires workspace context)
router.delete('/clear-all', requireAuth, clearAllNotifications);

export default router; 