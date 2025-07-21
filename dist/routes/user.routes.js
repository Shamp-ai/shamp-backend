"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const user_controller_1 = require("../controllers/user.controller");
const auth_1 = require("../middleware/auth");
const validate_1 = require("../middleware/validate");
const zxcvbn_1 = __importDefault(require("zxcvbn"));
const zod_1 = require("zod");
const emailSchema = zod_1.z.string().email();
const passwordSchema = zod_1.z.string().min(8).refine(pw => (0, zxcvbn_1.default)(pw).score >= 3, { message: 'Password too weak' });
const signupSchema = zod_1.z.object({
    firstName: zod_1.z.string().min(1),
    lastName: zod_1.z.string().min(1),
    email: emailSchema,
    password: passwordSchema,
});
const loginSchema = zod_1.z.object({ email: emailSchema, password: zod_1.z.string() });
const inviteSchema = zod_1.z.object({ email: emailSchema, role: zod_1.z.enum(["admin", "member"]).optional() });
const changePasswordSchema = zod_1.z.object({ currentPassword: zod_1.z.string(), newPassword: passwordSchema });
const resetRequestSchema = zod_1.z.object({ email: emailSchema });
const resetSchema = zod_1.z.object({ token: zod_1.z.string().min(1), newPassword: passwordSchema });
const router = (0, express_1.Router)();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
// Signup route
router.post("/create-account", (0, validate_1.validateBody)(signupSchema), user_controller_1.createUserAccount);
// Forgot password and reset password
router.post("/forgot-password", (0, validate_1.validateBody)(resetRequestSchema), user_controller_1.requestPasswordReset);
router.post("/reset-password", (0, validate_1.validateBody)(resetSchema), user_controller_1.resetPassword);
// Email verification
router.get("/verify-email", user_controller_1.verifyEmail);
// Authentication and user management routes
router.post("/login", (0, validate_1.validateBody)(loginSchema), user_controller_1.emailLogin);
// Silent session refresh – cookie only
router.post("/refresh", auth_1.requireAuth, user_controller_1.refreshSession);
router.get("/", auth_1.requireWorkspaceAuth, user_controller_1.getUsers); // Requires workspace context
router.get("/me", auth_1.requireAuth, user_controller_1.getCurrentUser);
// Workspace settings routes (all require workspace context)
router.get("/workspace/max-agent-steps", auth_1.requireWorkspaceAuth, user_controller_1.getWorkspaceMaxAgentSteps);
router.put("/workspace", auth_1.requireWorkspaceAuth, user_controller_1.updateWorkspace);
router.get("/workspace/admin", auth_1.requireWorkspaceAuth, user_controller_1.getWorkspaceAdmin);
// Password helpers
router.get("/me/has-password", auth_1.requireAuth, user_controller_1.hasPassword);
router.post("/change-password", auth_1.requireAuth, (0, validate_1.validateBody)(changePasswordSchema), user_controller_1.changePassword);
// Irreversible account & data deletion – must come before the generic ':id' routes
router.delete("/actual-delete", auth_1.requireAuth, user_controller_1.actualDeleteUser);
// Generic user routes
router.put("/:id", auth_1.requireAuth, (0, validate_1.validateParams)(idParamSchema), user_controller_1.updateUser);
router.delete("/:id", auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), user_controller_1.deleteUser); // Requires workspace context
router.post("/invite", auth_1.requireWorkspaceAuth, (0, validate_1.validateBody)(inviteSchema), user_controller_1.inviteUser); // Now requires workspace context
router.post("/accept-invite", user_controller_1.acceptInvite);
router.post("/join-workspace", auth_1.requireAuth, user_controller_1.joinWorkspaceViaInvite); // For existing users to join workspaces
router.post("/seamless-join-workspace", user_controller_1.seamlessJoinWorkspace); // No auth required - handles it internally
// Google OAuth routes
router.get("/auth/google", user_controller_1.startGoogleAuth);
router.get("/auth/google/callback", user_controller_1.handleGoogleCallback);
exports.default = router;
