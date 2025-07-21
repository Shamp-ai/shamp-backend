"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.actualDeleteUser = exports.seamlessJoinWorkspace = exports.joinWorkspaceViaInvite = exports.getWorkspaceAdmin = exports.updateWorkspace = exports.getWorkspaceMaxAgentSteps = exports.changePassword = exports.hasPassword = exports.verifyEmail = exports.resetPassword = exports.requestPasswordReset = exports.handleGoogleCallback = exports.startGoogleAuth = exports.acceptInvite = exports.inviteUser = exports.emailLogin = exports.getCurrentUser = exports.deleteUser = exports.updateUser = exports.getUsers = exports.createUserAccount = exports.refreshSession = void 0;
const user_model_1 = __importDefault(require("../models/user.model"));
const workspace_model_1 = __importDefault(require("../models/workspace.model"));
const workspaceMembership_model_1 = __importDefault(require("../models/workspaceMembership.model"));
const validation_1 = require("../utils/validation");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const googleAuthService = __importStar(require("../services/googleAuth.service"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const resend_service_1 = require("../services/resend.service");
const emailTemplate_service_1 = require("../services/emailTemplate.service");
const permissions_1 = require("../utils/permissions");
const autumn_service_1 = require("../services/autumn.service");
const project_model_1 = __importDefault(require("../models/project.model"));
const test_model_1 = __importDefault(require("../models/test.model"));
const persona_model_1 = __importDefault(require("../models/persona.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const artifact_model_1 = __importDefault(require("../models/artifact.model"));
const notification_model_1 = __importDefault(require("../models/notification.model"));
const issue_model_1 = __importDefault(require("../models/issue.model"));
const batchTest_model_1 = __importDefault(require("../models/batchTest.model"));
const batchPersona_model_1 = __importDefault(require("../models/batchPersona.model"));
const testSchedule_model_1 = __importDefault(require("../models/testSchedule.model"));
const agentMemory_service_1 = require("../services/agentMemory.service");
const autumn_service_2 = require("../services/autumn.service");
const ttsAudio_model_1 = __importDefault(require("../models/ttsAudio.model"));
const cloudinary_service_1 = require("../services/cloudinary.service");
const elevenlabs_service_1 = require("../services/elevenlabs.service");
const errors_1 = require("../utils/errors");
const INVITE_SECRET = process.env.INVITE_SECRET || 'supersecret';
// Helper to set auth cookie consistently
function setAuthCookie(res, token) {
    res.cookie('auth', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 15 * 60 * 1000, // 15 minutes
    });
}
// Silent session refresh: verify existing auth cookie via requireAuth middleware,
// then issue a fresh cookie with a new 15-minute window.
const refreshSession = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: 'Not authenticated' });
        const token = jsonwebtoken_1.default.sign({ userId: req.user._id }, process.env.JWT_SECRET, { expiresIn: '15m' });
        setAuthCookie(res, token);
        return res.status(204).send();
    }
    catch (err) {
        return res.status(500).json({ error: 'Failed to refresh session' });
    }
};
exports.refreshSession = refreshSession;
const createUserAccount = async (req, res) => {
    try {
        let { firstName, lastName, email, password, profilePicture } = req.body;
        // Input validation
        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({ error: "firstName, lastName, email, and password are required." });
        }
        // Password validation
        if (!(0, validation_1.validatePassword)(password)) {
            return res.status(400).json({
                error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character."
            });
        }
        // Validate email format
        if (!(0, validation_1.validateEmail)(email)) {
            return res.status(400).json({ error: "A valid email is required." });
        }
        // Capitalize first and last names
        firstName = (0, validation_1.capitalizeName)(firstName);
        lastName = (0, validation_1.capitalizeName)(lastName);
        // Check if user already exists
        const existingUser = await user_model_1.default.findOne({ email });
        if (existingUser) {
            if (existingUser.provider === 'google') {
                return res.status(409).json({ error: "You already created an account with Google for this email. Please log in with Google or use the 'Forgot password' flow to set a password for this account." });
            }
            return res.status(409).json({ error: "An account with this email already exists." });
        }
        // Hash the password
        const hashedPassword = await bcryptjs_1.default.hash(password, 10);
        // Generate a verification token (JWT)
        const verificationToken = jsonwebtoken_1.default.sign({ email }, process.env.JWT_SECRET, { expiresIn: '1d' });
        // Create user in MongoDB (verified by default for direct signups)
        const user = await user_model_1.default.create({
            firstName,
            lastName,
            email,
            password: hashedPassword,
            profilePicture,
            provider: 'email',
            // role removed – admin rights handled via workspace membership
            emailVerified: false,
            verificationToken,
        });
        // Create default workspace for the new user
        const workspace = await workspace_model_1.default.create({
            name: `${firstName}'s Workspace`,
            ownerId: user._id,
            maxAgentStepsDefault: 50 // Default value
        });
        // Create workspace membership (user is admin of their own workspace)
        await workspaceMembership_model_1.default.create({
            workspace: workspace._id,
            user: user._id,
            role: 'admin',
            isActive: true,
            joinedAt: new Date()
        });
        // Set the user's default workspace
        user.defaultWorkspace = workspace._id;
        await user.save();
        // Seed Free plan in Autumn for this new workspace and capture potential checkout URL
        let checkoutUrl;
        try {
            await (0, autumn_service_1.createCustomer)({
                workspaceId: workspace._id.toString(),
                customerName: `${firstName} ${lastName}`.trim(),
                customerEmail: user.email,
            });
            checkoutUrl = undefined;
        }
        catch (billingErr) {
            console.error('Failed to seed Free plan in Autumn:', billingErr);
            // do not block signup – continue
        }
        // Issue JWT for login
        const token = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
        // Set HttpOnly auth cookie
        setAuthCookie(res, token);
        // Send verification email
        const frontendLoginUrl = `${process.env.FRONTEND_URL}?verified=1`;
        const backendVerifyUrl = `${process.env.BACKEND_URL || 'http://localhost:4000'}/api/users/verify-email?token=${verificationToken}&callbackURL=${encodeURIComponent(frontendLoginUrl)}`;
        await (0, emailTemplate_service_1.sendTemplatedEmail)({
            to: user.email,
            subject: 'Verify your email address',
            template: 'verify-email',
            data: {
                firstName,
                verifyUrl: backendVerifyUrl,
            },
        });
        // Notify admin about new signup
        try {
            await (0, resend_service_1.sendEmail)({
                to: 'kerebipreye@gmail.com',
                subject: '🆕 New Shamp user signup',
                text: `A new user ${firstName} ${lastName} has just signed up with the email: ${user.email}`,
                html: `<p>A new user <strong>${firstName} ${lastName}</strong> has just signed up with the email: <strong>${user.email}</strong></p>`,
            });
        }
        catch (notifyErr) {
            console.error('Failed to send admin notification for new signup:', notifyErr);
        }
        return res.status(201).json({ user, token, checkoutUrl });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to create account');
    }
};
exports.createUserAccount = createUserAccount;
const getUsers = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Check if user has admin role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (userRole !== 'admin') {
            return res.status(403).json({ error: "Forbidden: Only workspace admins can access user list" });
        }
        // Get all members of this workspace
        const workspaceMembers = await (0, permissions_1.getWorkspaceMembers)(req.workspaceId);
        const formatted = workspaceMembers.map(member => ({
            _id: member.user._id,
            fullName: `${member.user.firstName ?? ''} ${member.user.lastName ?? ''}`.trim(),
            email: member.user.email,
            role: member.role, // workspace role, not user.role
            profilePicture: member.user.profilePicture ?? '',
        }));
        res.json(formatted);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch users');
    }
};
exports.getUsers = getUsers;
const updateUser = async (req, res) => {
    try {
        if (!req.user || req.user._id.toString() !== req.params.id) {
            return res.status(403).json({ error: "Forbidden: You can only update your own details." });
        }
        // Capitalize names if they are being updated
        const updateData = { ...req.body };
        if (updateData.firstName) {
            updateData.firstName = (0, validation_1.capitalizeName)(updateData.firstName);
        }
        if (updateData.lastName) {
            updateData.lastName = (0, validation_1.capitalizeName)(updateData.lastName);
        }
        const user = await user_model_1.default.findByIdAndUpdate(req.params.id, updateData, { new: true });
        if (!user)
            return res.status(404).json({ error: "User not found" });
        res.json(user);
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update user');
    }
};
exports.updateUser = updateUser;
const deleteUser = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Check if user has admin role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (userRole !== 'admin') {
            return res.status(403).json({ error: "Forbidden: Only workspace admins can delete users" });
        }
        // Check if target user exists and is in this workspace
        const targetMembership = await workspaceMembership_model_1.default.findOne({
            workspace: req.workspaceId,
            user: req.params.id,
            isActive: true
        }).populate('user');
        if (!targetMembership) {
            return res.status(404).json({ error: "User not found in this workspace" });
        }
        // Prevent admin from deleting themselves
        if (req.params.id === req.user._id) {
            return res.status(403).json({ error: "Forbidden: You cannot delete yourself" });
        }
        // Check if target user is the workspace owner
        const workspace = await workspace_model_1.default.findById(req.workspaceId);
        if (workspace && workspace.ownerId.toString() === req.params.id) {
            return res.status(403).json({ error: "Forbidden: Cannot delete workspace owner" });
        }
        // Remove workspace membership (hard delete)
        await workspaceMembership_model_1.default.findByIdAndDelete(targetMembership._id);
        res.json({ message: "User removed from workspace" });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to delete user');
    }
};
exports.deleteUser = deleteUser;
const getCurrentUser = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: "Not authenticated" });
        const user = await user_model_1.default.findById(req.user._id).populate('defaultWorkspace', 'name');
        if (!user)
            return res.status(404).json({ error: "User not found" });
        const userObj = user.toObject();
        delete userObj.password;
        // Add workspace context information
        let currentWorkspace = null;
        let currentWorkspaceRole = null;
        // If there's a current workspace context, get workspace info and user's role
        if (req.workspaceId) {
            try {
                const workspace = await workspace_model_1.default.findById(req.workspaceId);
                const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
                if (workspace && userRole) {
                    currentWorkspace = {
                        _id: workspace._id,
                        name: workspace.name,
                        ownerId: workspace.ownerId
                    };
                    currentWorkspaceRole = userRole;
                }
            }
            catch (err) {
                console.warn('Error fetching current workspace info:', err);
            }
        }
        // Get all workspaces the user belongs to for workspace switching
        const userWorkspaces = await workspaceMembership_model_1.default.find({
            user: req.user._id,
            isActive: true
        }).populate('workspace', 'name ownerId').sort({ joinedAt: 1 });
        const workspaces = userWorkspaces.map(membership => ({
            _id: membership.workspace._id,
            name: membership.workspace.name,
            role: membership.role,
            isOwner: membership.workspace.ownerId.toString() === req.user._id,
            joinedAt: membership.joinedAt
        }));
        res.json({
            ...userObj,
            currentWorkspace,
            currentWorkspaceRole,
            workspaces,
            defaultWorkspace: user.defaultWorkspace
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to fetch current user');
    }
};
exports.getCurrentUser = getCurrentUser;
const emailLogin = async (req, res) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ error: "Email and password are required." });
        }
        const user = await user_model_1.default.findOne({ email });
        if (!user) {
            return res.status(400).json({ error: "No account found with this email." });
        }
        if (!user.password) {
            return res.status(400).json({ error: "This account does not have a password set. Please log in with Google or use 'Forgot password' to set a password." });
        }
        const isMatch = await bcryptjs_1.default.compare(password, user.password || '');
        if (!isMatch) {
            return res.status(400).json({ error: "Incorrect password. Please try again." });
        }
        if (!user.emailVerified) {
            return res.status(400).json({ error: "Please verify your email address before logging in." });
        }
        // Issue JWT
        const token = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
        res.setHeader("set-auth-token", token);
        setAuthCookie(res, token);
        return res.status(200).json({ user, token });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Login failed');
    }
};
exports.emailLogin = emailLogin;
const inviteUser = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Check if user has admin role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (userRole !== 'admin') {
            return res.status(403).json({ error: "Only workspace admins can invite users" });
        }
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ error: "Email is required." });
        }
        // Validate email format using shared util
        if (!(0, validation_1.validateEmail)(email)) {
            return res.status(400).json({ error: "A valid email is required." });
        }
        // Check if user already exists and if they're already a member of this workspace
        const existingUser = await user_model_1.default.findOne({ email });
        if (existingUser) {
            const existingMembership = await workspaceMembership_model_1.default.findOne({
                workspace: req.workspaceId,
                user: existingUser._id,
                isActive: true
            });
            if (existingMembership) {
                return res.status(409).json({ error: "User is already a member of this workspace" });
            }
        }
        // Look up inviter info to personalise email
        const inviter = await user_model_1.default.findById(req.user._id);
        const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : 'A teammate';
        // Generate invite token (valid for 2 days) - includes workspaceId
        const token = jsonwebtoken_1.default.sign({ inviterId: req.user._id, workspaceId: req.workspaceId, email }, INVITE_SECRET, { expiresIn: '2d' });
        // Get workspace name for email
        const workspace = await workspace_model_1.default.findById(req.workspaceId);
        const workspaceName = workspace?.name || 'a Shamp workspace';
        // Send different emails based on whether user already exists
        if (existingUser) {
            // Existing user - send join workspace email
            const joinUrl = `${process.env.FRONTEND_URL}/join-workspace?token=${token}`;
            await (0, emailTemplate_service_1.sendTemplatedEmail)({
                to: email,
                subject: `${inviterName} invited you to join ${workspaceName}!`,
                template: 'invite-existing',
                data: { inviterName, workspaceName, joinUrl, expiresInDays: 2 }
            });
        }
        else {
            // New user - send account creation email
            const inviteUrl = `${process.env.FRONTEND_URL}/accept-invite?token=${token}`;
            await (0, emailTemplate_service_1.sendTemplatedEmail)({
                to: email,
                subject: `${inviterName} invited you to join ${workspaceName}!`,
                template: 'invite-new',
                data: { inviterName, workspaceName, inviteUrl, expiresInDays: 2 }
            });
        }
        const userType = existingUser ? 'existing user' : 'new user';
        res.json({
            message: "Invite sent.",
            userType // Optional: let frontend know what type of invite was sent
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to send invite');
    }
};
exports.inviteUser = inviteUser;
const acceptInvite = async (req, res) => {
    try {
        const { token, password, firstName, lastName, profilePicture } = req.body;
        if (!token) {
            return res.status(400).json({ error: "token is required." });
        }
        // Verify token
        let payload;
        try {
            payload = jsonwebtoken_1.default.verify(token, INVITE_SECRET);
        }
        catch {
            return res.status(400).json({ error: "Invalid or expired invite token." });
        }
        // Extract workspaceId from token
        const { workspaceId, inviterId, email } = payload;
        if (!workspaceId || !inviterId || !email) {
            return res.status(400).json({ error: "Invalid invite token format." });
        }
        // Check if workspace exists
        const workspace = await workspace_model_1.default.findById(workspaceId);
        if (!workspace) {
            return res.status(400).json({ error: "Workspace not found." });
        }
        // Check if user already exists
        const existingUser = await user_model_1.default.findOne({ email });
        if (existingUser) {
            // Case B: User with existing account
            // Check if they're already a member of this workspace
            const existingMembership = await workspaceMembership_model_1.default.findOne({
                workspace: workspaceId,
                user: existingUser._id,
                isActive: true
            });
            if (existingMembership) {
                return res.status(409).json({ error: "You are already a member of this workspace." });
            }
            // Create workspace membership for existing user
            await workspaceMembership_model_1.default.create({
                workspace: workspaceId,
                user: existingUser._id,
                role: 'member',
                isActive: true,
                joinedAt: new Date()
            });
            // Issue JWT for login
            const jwtToken = jsonwebtoken_1.default.sign({ userId: existingUser._id, email: existingUser.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
            return res.status(200).json({
                user: existingUser,
                token: jwtToken,
                message: "Successfully joined workspace!"
            });
        }
        else {
            // Case A: New user account
            if (!password || !firstName || !lastName) {
                return res.status(400).json({ error: "password, firstName, and lastName are required for new accounts." });
            }
            // Validate names
            if (!firstName.trim() || !lastName.trim()) {
                return res.status(400).json({ error: "First and last name cannot be empty." });
            }
            // Hash the password
            const hashedPassword = await bcryptjs_1.default.hash(password, 10);
            // Create new user (without deprecated invitedBy field)
            const user = await user_model_1.default.create({
                firstName,
                lastName,
                email,
                password: hashedPassword,
                profilePicture,
                provider: 'email',
                // role removed – workspace roles are handled per workspace
                emailVerified: true,
            });
            // Create workspace membership for the new user in inviter's workspace
            await workspaceMembership_model_1.default.create({
                workspace: workspaceId,
                user: user._id,
                role: 'member',
                isActive: true,
                joinedAt: new Date()
            });
            // Also create a **default personal workspace** for the new user (mirrors normal signup flow)
            const personalWs = await workspace_model_1.default.create({
                name: `${firstName}'s Workspace`,
                ownerId: user._id,
                maxAgentStepsDefault: 50,
            });
            await workspaceMembership_model_1.default.create({
                workspace: personalWs._id,
                user: user._id,
                role: 'admin',
                isActive: true,
                joinedAt: new Date(),
            });
            user.defaultWorkspace = personalWs._id;
            await user.save();
            // Seed Free plan in Autumn for personal workspace
            try {
                await (0, autumn_service_1.createCustomer)({
                    workspaceId: personalWs._id.toString(),
                    customerName: `${firstName} ${lastName}`.trim(),
                    customerEmail: user.email,
                });
                var checkoutUrl = undefined;
            }
            catch (e) {
                console.error('Failed to seed Free plan for invitee:', e);
            }
            // Issue JWT for login
            const jwtToken = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
            // Notify admin about new user account created via invite
            try {
                await (0, resend_service_1.sendEmail)({
                    to: 'kerebipreye@gmail.com',
                    subject: '🆕 New Shamp user signup (Invite)',
                    text: `A new user ${firstName} ${lastName} has created an account via invite with the email: ${user.email}`,
                    html: `<p>A new user <strong>${firstName} ${lastName}</strong> has created an account via invite with the email: <strong>${user.email}</strong></p>`,
                });
            }
            catch (notifyErr) {
                console.error('Failed to send admin notification for new signup via invite:', notifyErr);
            }
            return res.status(201).json({
                user,
                token: jwtToken,
                checkoutUrl,
                message: 'Account created and joined workspace!',
            });
        }
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to accept invite');
    }
};
exports.acceptInvite = acceptInvite;
// Start Google OAuth (redirect to Google)
const startGoogleAuth = (req, res) => {
    const { inviteToken } = req.query;
    // Pass invite token directly in state (if present)
    const state = inviteToken ? JSON.stringify({ inviteToken }) : JSON.stringify({});
    const url = googleAuthService.getGoogleAuthUrl(state);
    res.redirect(url);
};
exports.startGoogleAuth = startGoogleAuth;
// Google OAuth callback
const handleGoogleCallback = async (req, res) => {
    try {
        const { code, state } = req.query;
        const stateInfo = state ? JSON.parse(state) : {};
        const googleUser = await googleAuthService.getGoogleUser(code);
        if (!googleUser.email) {
            return res.status(400).send('Google account has no email.');
        }
        let invitePayload = null;
        // If there's an invite token, verify it
        if (stateInfo.inviteToken) {
            try {
                invitePayload = jsonwebtoken_1.default.verify(stateInfo.inviteToken, INVITE_SECRET);
            }
            catch (err) {
                console.warn('Invalid invite token in Google OAuth:', err);
                // Continue without invite - user can still sign up normally
            }
        }
        // Find or create user
        let user = await user_model_1.default.findOne({ email: googleUser.email });
        let isNewUser = false;
        if (!user) {
            isNewUser = true;
            user = await user_model_1.default.create({
                email: googleUser.email,
                provider: 'google',
                firstName: googleUser.name?.split(' ')[0] || '',
                lastName: googleUser.name?.split(' ').slice(1).join(' ') || '',
                profilePicture: googleUser.picture,
                // role removed – handled by membership
                emailVerified: true,
            });
        }
        else {
            // Update existing user info
            if (!user.emailVerified) {
                user.emailVerified = true;
            }
            // Update profilePicture if logging in with Google and picture is available
            if (googleUser.picture && user.profilePicture !== googleUser.picture) {
                user.profilePicture = googleUser.picture;
            }
            // Optionally update names as well
            if (googleUser.name) {
                const [firstName, ...lastName] = googleUser.name.split(' ');
                user.firstName = firstName || user.firstName;
                user.lastName = lastName.join(' ') || user.lastName;
            }
            await user.save();
        }
        // Handle invite if present
        if (invitePayload && invitePayload.workspaceId && invitePayload.email === googleUser.email) {
            // Check if workspace exists
            const workspace = await workspace_model_1.default.findById(invitePayload.workspaceId);
            if (workspace) {
                // Check if user is already a member
                const existingMembership = await workspaceMembership_model_1.default.findOne({
                    workspace: invitePayload.workspaceId,
                    user: user._id,
                    isActive: true
                });
                if (!existingMembership) {
                    // Create workspace membership
                    await workspaceMembership_model_1.default.create({
                        workspace: invitePayload.workspaceId,
                        user: user._id,
                        role: 'member',
                        isActive: true,
                        joinedAt: new Date()
                    });
                }
            }
        }
        // Prepare JWT and base redirect URL early so we can include them in billing checkout success URL
        const token = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
        // Set auth cookie for OAuth flow
        setAuthCookie(res, token);
        const redirectUrl = invitePayload
            ? `${process.env.FRONTEND_URL}/home?invited=true`
            : `${process.env.FRONTEND_URL}/home`;
        // Variable to hold potential checkout URL coming from Autumn
        let checkoutUrl;
        // Create default workspace for new users
        if (isNewUser) {
            try {
                // Create default workspace for the new user
                const workspace = await workspace_model_1.default.create({
                    name: `${user.firstName}'s Workspace`,
                    ownerId: user._id,
                    maxAgentStepsDefault: 50 // Default value
                });
                // Create workspace membership (user is admin of their own workspace)
                await workspaceMembership_model_1.default.create({
                    workspace: workspace._id,
                    user: user._id,
                    role: 'admin',
                    isActive: true,
                    joinedAt: new Date()
                });
                // Set the user's default workspace
                user.defaultWorkspace = workspace._id;
                // Seed Free plan in Autumn for this new workspace – capture checkout URL if returned
                try {
                    await (0, autumn_service_1.createCustomer)({
                        workspaceId: workspace._id.toString(),
                        customerName: `${user.firstName} ${user.lastName}`.trim(),
                        customerEmail: user.email,
                    });
                    checkoutUrl = undefined;
                }
                catch (billingErr) {
                    console.error('Failed to seed Free plan in Autumn (Google OAuth):', billingErr);
                }
                await user.save();
                // Notify admin about new Google OAuth signup
                try {
                    await (0, resend_service_1.sendEmail)({
                        to: 'kerebipreye@gmail.com',
                        subject: '🆕 New Shamp user signup (Google)',
                        text: `A new user ${user.firstName} ${user.lastName} has signed up via Google OAuth with the email: ${user.email}`,
                        html: `<p>A new user <strong>${user.firstName} ${user.lastName}</strong> has signed up via Google OAuth with the email: <strong>${user.email}</strong></p>`,
                    });
                }
                catch (notifyErr) {
                    console.error('Failed to send admin notification for new Google signup:', notifyErr);
                }
            }
            catch (e) {
                console.warn('Failed to create workspace for Google user:', e.message);
            }
        }
        // Redirect either to checkout or straight to the app
        if (checkoutUrl) {
            return res.redirect(checkoutUrl);
        }
        return res.redirect(redirectUrl);
    }
    catch (err) {
        console.error('Google OAuth error:', err);
        res.status(500).send('Google authentication failed');
    }
};
exports.handleGoogleCallback = handleGoogleCallback;
const requestPasswordReset = async (req, res) => {
    const { email } = req.body;
    if (!email) {
        return res.status(400).json({ error: "Email is required." });
    }
    const user = await user_model_1.default.findOne({ email });
    if (!user) {
        // Always return success for security
        return res.json({ message: "If an account with that email exists, a password reset link has been sent." });
    }
    // Generate reset token (JWT)
    const resetToken = jsonwebtoken_1.default.sign({ email: user.email }, process.env.JWT_SECRET, { expiresIn: '1h' });
    user.resetPasswordToken = resetToken;
    await user.save();
    // Send reset email
    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}`;
    await (0, emailTemplate_service_1.sendTemplatedEmail)({
        to: user.email,
        subject: 'Reset your password',
        template: 'password-reset',
        data: {
            firstName: user.firstName || '',
            resetUrl,
        },
    });
    return res.json({ message: "If an account with that email exists, a password reset link has been sent." });
};
exports.requestPasswordReset = requestPasswordReset;
const resetPassword = async (req, res) => {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
        return res.status(400).json({ error: "Token and new password are required." });
    }
    if (!(0, validation_1.validatePassword)(newPassword)) {
        return res.status(400).json({
            error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character."
        });
    }
    let decoded;
    try {
        decoded = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
    }
    catch {
        return res.status(400).json({ error: "Invalid or expired reset token." });
    }
    const user = await user_model_1.default.findOne({ email: decoded.email, resetPasswordToken: token });
    if (!user) {
        return res.status(400).json({ error: "Invalid or expired reset token." });
    }
    user.password = await bcryptjs_1.default.hash(newPassword, 10);
    user.resetPasswordToken = undefined;
    await user.save();
    return res.json({ message: "Password has been reset successfully." });
};
exports.resetPassword = resetPassword;
const verifyEmail = async (req, res) => {
    const { token, callbackURL } = req.query;
    if (!token || typeof token !== 'string') {
        return res.status(400).send('Missing or invalid token');
    }
    try {
        // Decode the token
        const decoded = jsonwebtoken_1.default.verify(token, process.env.JWT_SECRET);
        const email = decoded.email;
        if (!email) {
            throw new Error('Invalid token payload');
        }
        // Find the user
        const user = await user_model_1.default.findOne({ email });
        if (!user) {
            return res.status(404).send('User not found');
        }
        if (user.emailVerified) {
            // Already verified
            if (callbackURL && typeof callbackURL === 'string') {
                return res.redirect(`${callbackURL}`);
            }
            return res.send('Email already verified!');
        }
        // Optionally: check verificationToken matches (for extra security)
        // if (user.verificationToken && user.verificationToken !== token) {
        //   return res.status(400).send('Invalid or expired verification token');
        // }
        // Mark as verified
        user.emailVerified = true;
        user.verificationToken = undefined;
        await user.save();
        if (callbackURL && typeof callbackURL === 'string') {
            return res.redirect(`${callbackURL}`);
        }
        return res.send('Your email has been verified. You can now log in.');
    }
    catch (err) {
        return res.status(400).send('Verification failed: ' + (err.message || 'Invalid token'));
    }
};
exports.verifyEmail = verifyEmail;
// -------- Password helpers -------------------------------------------------
const hasPassword = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: "Not authenticated" });
        const user = await user_model_1.default.findById(req.user._id).select("password");
        if (!user)
            return res.status(404).json({ error: "User not found" });
        res.json({ hasPassword: !!user.password });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to check password');
    }
};
exports.hasPassword = hasPassword;
const changePassword = async (req, res) => {
    try {
        if (!req.user)
            return res.status(401).json({ error: "Not authenticated" });
        const { currentPassword, newPassword } = req.body;
        if (!newPassword)
            return res.status(400).json({ error: "newPassword is required" });
        if (!(0, validation_1.validatePassword)(newPassword)) {
            return res.status(400).json({ error: "Password must be at least 8 characters and include lowercase, uppercase, number, and special character." });
        }
        const user = await user_model_1.default.findById(req.user._id);
        if (!user)
            return res.status(404).json({ error: "User not found" });
        if (user.password) {
            // User already has password; verify currentPassword
            if (!currentPassword) {
                return res.status(400).json({ error: "currentPassword is required" });
            }
            const match = await bcryptjs_1.default.compare(currentPassword, user.password);
            if (!match)
                return res.status(400).json({ error: "Current password is incorrect" });
        }
        // Hash new password
        const hashed = await bcryptjs_1.default.hash(newPassword, 10);
        user.password = hashed;
        await user.save();
        res.json({ success: true });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to change password');
    }
};
exports.changePassword = changePassword;
// Get workspace maxAgentStepsDefault
const getWorkspaceMaxAgentSteps = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const workspace = await workspace_model_1.default.findById(req.workspaceId);
        if (!workspace) {
            return res.status(404).json({ error: "Workspace not found" });
        }
        res.json({ maxAgentStepsDefault: workspace.maxAgentStepsDefault });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get workspace max agent steps');
    }
};
exports.getWorkspaceMaxAgentSteps = getWorkspaceMaxAgentSteps;
// Update workspace settings (admin only)
const updateWorkspace = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        // Check if user has admin role in this workspace
        const userRole = await (0, permissions_1.getUserWorkspaceRole)(req.user._id, req.workspaceId);
        if (userRole !== 'admin') {
            // Check if user is the workspace owner but doesn't have admin membership
            const workspaceForOwnerCheck = await workspace_model_1.default.findById(req.workspaceId);
            if (workspaceForOwnerCheck && workspaceForOwnerCheck.ownerId.toString() === req.user._id) {
                // Create or update workspace membership for owner
                await workspaceMembership_model_1.default.findOneAndUpdate({ workspace: req.workspaceId, user: req.user._id }, {
                    workspace: req.workspaceId,
                    user: req.user._id,
                    role: 'admin',
                    isActive: true,
                    joinedAt: new Date()
                }, { upsert: true, new: true });
            }
            else {
                return res.status(403).json({ error: "Only workspace admins can update workspace settings" });
            }
        }
        const { name, description, maxAgentStepsDefault } = req.body;
        // Validation
        const updateData = {};
        if (name !== undefined) {
            if (typeof name !== 'string' || name.trim().length === 0) {
                return res.status(400).json({ error: "Workspace name must be a non-empty string" });
            }
            if (name.trim().length > 100) {
                return res.status(400).json({ error: "Workspace name must be less than 100 characters" });
            }
            updateData.name = name.trim();
        }
        if (description !== undefined) {
            if (typeof description !== 'string') {
                return res.status(400).json({ error: "Description must be a string" });
            }
            if (description.length > 500) {
                return res.status(400).json({ error: "Description must be less than 500 characters" });
            }
            updateData.description = description.trim();
        }
        if (maxAgentStepsDefault !== undefined) {
            if (typeof maxAgentStepsDefault !== 'number' || maxAgentStepsDefault < 50 || maxAgentStepsDefault > 150) {
                return res.status(400).json({ error: "maxAgentStepsDefault must be a number between 50 and 150" });
            }
            updateData.maxAgentStepsDefault = maxAgentStepsDefault;
        }
        // Check if there's anything to update
        if (Object.keys(updateData).length === 0) {
            return res.status(400).json({ error: "At least one field (name, description, maxAgentStepsDefault) must be provided" });
        }
        const workspace = await workspace_model_1.default.findByIdAndUpdate(req.workspaceId, updateData, { new: true, runValidators: true });
        if (!workspace) {
            return res.status(404).json({ error: "Workspace not found" });
        }
        res.json({
            _id: workspace._id,
            name: workspace.name,
            description: workspace.description,
            maxAgentStepsDefault: workspace.maxAgentStepsDefault,
            ownerId: workspace.ownerId
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to update workspace');
    }
};
exports.updateWorkspace = updateWorkspace;
// Get workspace owner info
const getWorkspaceAdmin = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const workspace = await workspace_model_1.default.findById(req.workspaceId).populate('ownerId', 'firstName lastName email profilePicture');
        if (!workspace) {
            return res.status(404).json({ error: "Workspace not found" });
        }
        const owner = workspace.ownerId;
        if (!owner) {
            return res.status(404).json({ error: "Workspace owner not found" });
        }
        res.json({
            firstName: owner.firstName,
            lastName: owner.lastName,
            email: owner.email,
            profilePicture: owner.profilePicture
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to get workspace admin');
    }
};
exports.getWorkspaceAdmin = getWorkspaceAdmin;
const joinWorkspaceViaInvite = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) {
            return res.status(400).json({ error: "Invite token is required." });
        }
        if (!req.user) {
            return res.status(401).json({ error: "Not authenticated. Please log in first." });
        }
        // Verify invite token
        let payload;
        try {
            payload = jsonwebtoken_1.default.verify(token, INVITE_SECRET);
        }
        catch {
            return res.status(400).json({ error: "Invalid or expired invite token." });
        }
        // Extract workspaceId from token
        const { workspaceId, inviterId, email } = payload;
        if (!workspaceId || !inviterId || !email) {
            return res.status(400).json({ error: "Invalid invite token format." });
        }
        // Verify the invite is for the current user's email
        const currentUser = await user_model_1.default.findById(req.user._id).select('email');
        if (!currentUser) {
            return res.status(404).json({ error: "User not found." });
        }
        if (email !== currentUser.email) {
            return res.status(400).json({ error: "This invite is for a different email address." });
        }
        // Check if workspace exists
        const workspace = await workspace_model_1.default.findById(workspaceId);
        if (!workspace) {
            return res.status(400).json({ error: "Workspace not found." });
        }
        // Check if user is already a member of this workspace
        const existingMembership = await workspaceMembership_model_1.default.findOne({
            workspace: workspaceId,
            user: req.user._id,
            isActive: true
        });
        if (existingMembership) {
            return res.status(409).json({ error: "You are already a member of this workspace." });
        }
        // Create workspace membership
        await workspaceMembership_model_1.default.create({
            workspace: workspaceId,
            user: req.user._id,
            role: 'member',
            isActive: true,
            joinedAt: new Date()
        });
        // Fetch inviter to include their name in the response
        const inviter = await user_model_1.default.findById(inviterId).select('firstName lastName email');
        const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
        res.json({
            message: "Successfully joined workspace!",
            workspaceName: workspace.name,
            inviterName
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to join workspace via invite');
    }
};
exports.joinWorkspaceViaInvite = joinWorkspaceViaInvite;
// Seamless join workspace - handles authentication automatically
const seamlessJoinWorkspace = async (req, res) => {
    try {
        const { token } = req.body;
        if (!token) {
            return res.status(400).json({ error: "Invite token is required." });
        }
        // Verify invite token
        let payload;
        try {
            payload = jsonwebtoken_1.default.verify(token, INVITE_SECRET);
        }
        catch {
            return res.status(400).json({ error: "Invalid or expired invite token." });
        }
        // Extract data from token
        const { workspaceId, inviterId, email } = payload;
        if (!workspaceId || !inviterId || !email) {
            return res.status(400).json({ error: "Invalid invite token format." });
        }
        // Find user by email from the invite token
        let user = await user_model_1.default.findOne({ email });
        if (!user) {
            return res.status(404).json({ error: "User not found. Please create an account first." });
        }
        // Check if workspace exists
        const workspace = await workspace_model_1.default.findById(workspaceId);
        if (!workspace) {
            return res.status(400).json({ error: "Workspace not found." });
        }
        // Check if user is already a member of this workspace
        const existingMembership = await workspaceMembership_model_1.default.findOne({
            workspace: workspaceId,
            user: user._id,
            isActive: true
        });
        if (existingMembership) {
            // User is already a member, just return auth token and workspace info
            const authToken = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
            // Get inviter info
            const inviter = await user_model_1.default.findById(inviterId).select('firstName lastName email');
            const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
            return res.json({
                message: "You are already a member of this workspace!",
                workspaceName: workspace.name,
                inviterName,
                token: authToken,
                user: {
                    _id: user._id,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    profilePicture: user.profilePicture
                }
            });
        }
        // Create workspace membership
        await workspaceMembership_model_1.default.create({
            workspace: workspaceId,
            user: user._id,
            role: 'member',
            isActive: true,
            joinedAt: new Date()
        });
        // Generate auth token for the user
        const authToken = jsonwebtoken_1.default.sign({ userId: user._id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1d' });
        // Fetch inviter to include their name in the response
        const inviter = await user_model_1.default.findById(inviterId).select('firstName lastName email');
        const inviterName = inviter ? `${inviter.firstName || ''} ${inviter.lastName || ''}`.trim() || inviter.email : undefined;
        res.json({
            message: "Successfully joined workspace!",
            workspaceName: workspace.name,
            inviterName,
            token: authToken,
            user: {
                _id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                profilePicture: user.profilePicture
            }
        });
    }
    catch (err) {
        (0, errors_1.handleUnexpectedError)(res, err, 'Failed to join workspace');
    }
};
exports.seamlessJoinWorkspace = seamlessJoinWorkspace;
// -------- Hard delete user & all owned data ----------------------------------
/**
 * Permanently delete a user _and_ all data they own (workspaces they created plus
 * any records tied to those workspaces). This is **destructive** and cannot be
 * undone – use with care.
 *
 * Auth: user must be authenticated and deleting their own account (or future
 * super-admin could bypass by passing a userId param – not implemented now).
 */
const actualDeleteUser = async (req, res) => {
    try {
        if (!req.user) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const userId = req.user._id;
        // 1. Find workspaces owned by this user
        const ownedWorkspaces = await workspace_model_1.default.find({ ownerId: userId }).select("_id");
        const workspaceIds = ownedWorkspaces.map((w) => w._id);
        // Collect test ids before we wipe tests so we can delete agent memories
        const testsInOwnedWorkspaces = await test_model_1.default.find({ workspace: { $in: workspaceIds } }).select("_id");
        const testIdsForMemDeletion = testsInOwnedWorkspaces.map((t) => t._id.toString());
        // 2. Before wiping collections, delete TTS audio (Cloudinary + DB) and ElevenLabs voices tied to personas in these workspaces
        if (workspaceIds.length > 0) {
            // --- Clean up ElevenLabs voices and Cloudinary audio ---
            try {
                // Fetch personas in the owned workspaces to gather voice IDs
                const personasInWs = await persona_model_1.default.find({ workspace: { $in: workspaceIds } }).select("_id elevenLabsVoiceId");
                const personaIds = personasInWs.map((p) => p._id);
                const voiceIds = personasInWs.map((p) => p.elevenLabsVoiceId).filter(Boolean);
                // Delete ElevenLabs voices (best-effort)
                await Promise.all(voiceIds.map((vid) => (0, elevenlabs_service_1.deleteVoice)(vid).catch(() => null)));
                // Delete cached TTS audio in Cloudinary and DB
                const audios = await ttsAudio_model_1.default.find({ persona: { $in: personaIds } });
                await Promise.all(audios.map(async (audio) => {
                    try {
                        const m = audio.url.match(/\/persona_narrations\/([^\\.\/]+)\./);
                        if (m && m[1]) {
                            await cloudinary_service_1.CloudinaryService.deleteAudio(`persona_narrations/${m[1]}`);
                        }
                    }
                    catch { }
                }));
                await ttsAudio_model_1.default.deleteMany({ persona: { $in: personaIds } });
            }
            catch (cleanupErr) {
                console.error("Failed to clean up TTS audio / voices during user delete:", cleanupErr);
            }
            // 3. Delete all data scoped to those workspaces (in parallel for speed)
            await Promise.all([
                project_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                test_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                batchTest_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                persona_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                batchPersona_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                testrun_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                testSchedule_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                artifact_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                notification_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                issue_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
                workspaceMembership_model_1.default.deleteMany({ workspace: { $in: workspaceIds } }),
            ]);
            // Finally delete the workspaces themselves
            await workspace_model_1.default.deleteMany({ _id: { $in: workspaceIds } });
            // Attempt to cancel the product subscription(s) in Autumn for each workspace (best-effort)
            await Promise.all(workspaceIds.map((wsId) => (0, autumn_service_2.cancelProduct)({ workspaceId: wsId.toString(), productId: "free" }).catch(() => null)));
        }
        // Delete agent memories tied to tests we just removed
        try {
            await (0, agentMemory_service_1.deleteMemoriesByTestIds)(testIdsForMemDeletion);
        }
        catch (memErr) {
            console.error("Failed to delete agent memories:", memErr);
        }
        // 3. Remove memberships the user holds in workspaces they don't own
        await workspaceMembership_model_1.default.deleteMany({ user: userId });
        // 4. Delete any stray notifications addressed to this user (safety)
        await notification_model_1.default.deleteMany({ user: userId });
        // 5. Delete the user record
        await user_model_1.default.findByIdAndDelete(userId);
        return res.json({ success: true });
    }
    catch (err) {
        console.error("actualDeleteUser error:", err);
        res.status(500).json({ error: err.message || "Failed to delete user" });
    }
};
exports.actualDeleteUser = actualDeleteUser;
