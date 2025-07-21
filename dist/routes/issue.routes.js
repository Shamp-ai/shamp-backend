"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const issue_controller_1 = require("../controllers/issue.controller");
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// GET /api/issues - list all issues for the workspace
router.get('/', auth_1.requireWorkspaceAuth, issue_controller_1.getAllIssues);
// DELETE /api/issues/:id
router.delete('/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), issue_controller_1.deleteIssue);
router.put('/:id/resolve', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), issue_controller_1.markIssueResolved);
router.put('/:id/unresolve', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), issue_controller_1.markIssueUnresolved);
exports.default = router;
