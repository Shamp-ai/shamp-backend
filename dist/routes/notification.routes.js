"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const notification_controller_1 = require("../controllers/notification.controller");
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// GET /api/notifications - Get all notifications for workspace (requires workspace context)
// If a specific workspace is desired, pass ?workspace=ID or X-Workspace-Id header; otherwise returns all.
router.get('/', auth_1.requireAuth, notification_controller_1.getNotifications);
// PUT /api/notifications/mark-all-read - Mark all notifications as read for workspace (requires workspace context)
router.put('/mark-all-read', auth_1.requireAuth, notification_controller_1.markAllNotificationsAsRead);
// PUT /api/notifications/:id/read - mark a single notification as read
router.put('/:id/read', auth_1.requireAuth, (0, validate_1.validateParams)(idParamSchema), notification_controller_1.markNotificationAsRead);
// DELETE /api/notifications/clear-all - Clear (delete) all notifications for workspace (requires workspace context)
router.delete('/clear-all', auth_1.requireAuth, notification_controller_1.clearAllNotifications);
exports.default = router;
