"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const testSchedule_controller_1 = require("../controllers/testSchedule.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const objectIdRegex = /^[a-f\d]{24}$/i;
const oneOffScheduleSchema = zod_1.z.object({
    testId: zod_1.z.string().regex(objectIdRegex),
    personaId: zod_1.z.string().regex(objectIdRegex),
    scheduledFor: zod_1.z.string().datetime(),
});
const recurringSchema = zod_1.z.object({
    testId: zod_1.z.string().regex(objectIdRegex),
    personaId: zod_1.z.string().regex(objectIdRegex),
    recurrenceRule: zod_1.z.string().min(1),
});
const recurringUpdateSchema = zod_1.z.object({
    recurrenceRule: zod_1.z.string().min(1).optional(),
    active: zod_1.z.boolean().optional(),
});
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const router = express_1.default.Router();
// List all schedules for workspace (requires workspace context)
router.get('/', auth_1.requireWorkspaceAuth, testSchedule_controller_1.getWorkspaceSchedules);
// Trashed schedules list (requires workspace context)
router.get('/trashed', auth_1.requireWorkspaceAuth, testSchedule_controller_1.getTrashedSchedules);
// Empty trash - permanently delete all trashed test schedules (requires workspace context)
router.delete('/trash/empty', auth_1.requireWorkspaceAuth, testSchedule_controller_1.emptyTestScheduleTrash);
// One-off scheduled test runs (require workspace context)
router.post('/schedule', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(oneOffScheduleSchema), testSchedule_controller_1.scheduleTestRun);
router.patch('/schedule/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(oneOffScheduleSchema.partial()), testSchedule_controller_1.updateScheduledTestRun);
router.delete('/schedule/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.deleteScheduledTestRun);
// Recurring schedules (require workspace context)
router.post('/recurring', auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(recurringSchema), testSchedule_controller_1.createRecurringSchedule);
router.patch('/recurring/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), (0, validate_1.validateBody)(recurringUpdateSchema), testSchedule_controller_1.updateRecurringSchedule);
router.delete('/recurring/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.deleteRecurringSchedule);
router.get('/recurring', auth_1.requireWorkspaceAuth, testSchedule_controller_1.getRecurringSchedules);
// Cancel a scheduled test run (requires workspace context)
router.patch('/schedule/:id/cancel', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.cancelScheduledTestRun);
// Cancel a recurring schedule (requires workspace context)
router.patch('/recurring/:id/cancel', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.cancelRecurringSchedule);
// Trash & restore (require workspace context)
router.patch('/:id/trash', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.moveScheduleToTrash);
router.patch('/:id/restore', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), testSchedule_controller_1.restoreScheduleFromTrash);
exports.default = router;
