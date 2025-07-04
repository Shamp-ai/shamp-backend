import { Router } from 'express';
import { requireAuth, requireWorkspaceAuth } from '../middleware/auth';
import { 
  getNotifications, 
  markAllNotificationsAsRead, 
  clearAllNotifications 
} from '../controllers/notification.controller';

const router = Router();

// GET /api/notifications - Get all notifications for workspace (requires workspace context)
router.get('/', requireWorkspaceAuth, getNotifications);

// PUT /api/notifications/mark-all-read - Mark all notifications as read for workspace (requires workspace context)
router.put('/mark-all-read', requireWorkspaceAuth, markAllNotificationsAsRead);

// DELETE /api/notifications/clear-all - Clear (delete) all notifications for workspace (requires workspace context)
router.delete('/clear-all', requireWorkspaceAuth, clearAllNotifications);

export default router; 