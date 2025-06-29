import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { 
  getNotifications, 
  markAllNotificationsAsRead, 
  clearAllNotifications 
} from '../controllers/notification.controller';

const router = Router();

// GET /api/notifications - Get all notifications for admin group
router.get('/', requireAuth, getNotifications);

// PUT /api/notifications/mark-all-read - Mark all notifications as read for admin group
router.put('/mark-all-read', requireAuth, markAllNotificationsAsRead);

// DELETE /api/notifications/clear-all - Clear (delete) all notifications for admin group
router.delete('/clear-all', requireAuth, clearAllNotifications);

export default router; 