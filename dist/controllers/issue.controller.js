"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.markIssueUnresolved = exports.markIssueResolved = exports.deleteIssue = exports.getAllIssues = void 0;
const issue_model_1 = __importDefault(require("../models/issue.model"));
const permissions_1 = require("../utils/permissions");
const errors_1 = require("../utils/errors");
// Helper to convert any ObjectId-like to string
const toStr = (id) => (typeof id === 'string' ? id : id?.toString());
// GET /api/issues - list all issues for the caller's workspace
const getAllIssues = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        // Legacy support: fetch tests for docs without workspace field
        const workspaceTests = await (0, permissions_1.getWorkspaceTests)(req.workspaceId);
        const testIds = workspaceTests.map(t => t._id);
        // Fetch issues belonging to this workspace (new docs) OR legacy docs whose test is in workspace
        const issues = await issue_model_1.default.find({
            $or: [
                { workspace: req.workspaceId },
                { workspace: { $exists: false }, test: { $in: testIds } },
            ],
        })
            .populate({ path: 'test', select: 'name' })
            .populate({ path: 'persona', select: 'name avatarUrl' })
            .lean();
        // Map to response shape
        const result = issues.map((iss) => ({
            _id: iss._id,
            testRunId: iss.testRun?.toString(),
            testName: iss.testName || (iss.test && iss.test.name) || '',
            personaName: iss.personaName || (iss.persona && iss.persona.name) || '',
            personaAvatarUrl: iss.persona && iss.persona.avatarUrl ? iss.persona.avatarUrl : undefined,
            uiIssues: iss.uiIssues || [],
            accessibilityIssues: iss.accessibilityIssues || [],
            copyIssues: iss.copyIssues || [],
            interactionIssues: iss.interactionIssues || [],
            contextConfusion: iss.contextConfusion || [],
            resolved: iss.resolved || false,
            createdAt: iss.createdAt,
        }));
        // Sort newest first
        result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        res.json(result);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch issues');
    }
};
exports.getAllIssues = getAllIssues;
// DELETE /api/issues/:id - delete a single issue document (workspace scoped)
const deleteIssue = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        }
        const { id } = req.params;
        if (!id)
            return res.status(400).json({ error: 'id param is required' });
        const issue = await issue_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
        if (!issue)
            return res.status(404).json({ error: 'Issue not found' });
        // First, if issue has workspace field, enforce it directly
        if (issue.workspace) {
            if (toStr(issue.workspace) !== req.workspaceId) {
                res.status(403).json({ error: 'Forbidden' });
                return null;
            }
        }
        else {
            // Legacy doc: fallback to test creator workspace membership check
            const testCreator = issue.test?.createdBy;
            if (!testCreator) {
                res.status(500).json({ error: 'Issue test creator not found' });
                return null;
            }
            const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(testCreator._id.toString(), req.workspaceId);
            if (!hasAccess) {
                res.status(403).json({ error: 'Forbidden' });
                return null;
            }
        }
        await issue.deleteOne();
        // Emit socket event
        const io = req.app.get('io');
        if (io) {
            io.emit('issue:deleted', { _id: id, workspace: req.workspaceId });
        }
        res.json({ success: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete issue');
    }
};
exports.deleteIssue = deleteIssue;
// Helper to fetch issue and verify workspace ownership
async function fetchIssueIfAuthorized(req, res) {
    const { id } = req.params;
    if (!id) {
        res.status(400).json({ error: 'id param is required' });
        return null;
    }
    if (!req.user || !req.workspaceId) {
        res.status(401).json({ error: 'Not authenticated or workspace context missing' });
        return null;
    }
    const issue = await issue_model_1.default.findById(id).populate({ path: 'test', populate: { path: 'createdBy' } });
    if (!issue) {
        res.status(404).json({ error: 'Issue not found' });
        return null;
    }
    // First, if issue has workspace field, enforce it directly
    if (issue.workspace) {
        if (toStr(issue.workspace) !== req.workspaceId) {
            res.status(403).json({ error: 'Forbidden' });
            return null;
        }
    }
    else {
        // Legacy doc: fallback to test creator workspace membership check
        const testCreator = issue.test?.createdBy;
        if (!testCreator) {
            res.status(500).json({ error: 'Issue test creator not found' });
            return null;
        }
        const hasAccess = await (0, permissions_1.checkWorkspaceAccess)(testCreator._id.toString(), req.workspaceId);
        if (!hasAccess) {
            res.status(403).json({ error: 'Forbidden' });
            return null;
        }
    }
    return issue;
}
// PUT /api/issues/:id/resolve
const markIssueResolved = async (req, res) => {
    try {
        const issue = await fetchIssueIfAuthorized(req, res);
        if (!issue)
            return;
        if (!issue.resolved) {
            issue.resolved = true;
            await issue.save();
        }
        // Emit socket event
        const io = req.app.get('io');
        if (io) {
            io.emit('issue:updated', { ...(issue.toObject ? issue.toObject() : issue), workspace: req.workspaceId });
        }
        res.json({ success: true, resolved: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to mark issue as resolved');
    }
};
exports.markIssueResolved = markIssueResolved;
// PUT /api/issues/:id/unresolve
const markIssueUnresolved = async (req, res) => {
    try {
        const issue = await fetchIssueIfAuthorized(req, res);
        if (!issue)
            return;
        if (issue.resolved) {
            issue.resolved = false;
            await issue.save();
        }
        // Emit socket event
        const io2 = req.app.get('io');
        if (io2) {
            io2.emit('issue:updated', { ...(issue.toObject ? issue.toObject() : issue), workspace: req.workspaceId });
        }
        res.json({ success: true, resolved: false });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to mark issue as unresolved');
    }
};
exports.markIssueUnresolved = markIssueUnresolved;
