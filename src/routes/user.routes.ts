import { Router } from "express";
import {
  createUserAccount,
  getUsers,
  updateUser,
  deleteUser,
  getCurrentUser,
  emailLogin,
  inviteUser,
  acceptInvite,
  joinWorkspaceViaInvite,
  seamlessJoinWorkspace,
  startGoogleAuth,
  handleGoogleCallback,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  hasPassword,
  changePassword,
  getWorkspaceMaxAgentSteps,
  updateWorkspace,
  getWorkspaceAdmin,
  actualDeleteUser,
  // refreshSession,
} from "../controllers/user.controller";
import { requireAuth, requireWorkspaceAuth } from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import zxcvbn from 'zxcvbn';
import { z } from "zod";
import { runWorkspaceTests, pauseWorkspaceTests, resumeWorkspaceTests, stopWorkspaceTests } from "../controllers/workspaceTests.controller";

const emailSchema = z.string().email();
const passwordSchema = z.string().min(8).refine(pw => zxcvbn(pw).score >= 3, { message: 'Password too weak' });

const signupSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: emailSchema,
  password: passwordSchema,
});

const loginSchema = z.object({ email: emailSchema, password: z.string() });

const inviteSchema = z.object({ email: emailSchema, role: z.enum(["admin","member"]).optional() });

const changePasswordSchema = z.object({ currentPassword: z.string(), newPassword: passwordSchema });

const resetRequestSchema = z.object({ email: emailSchema });

const resetSchema = z.object({ token: z.string().min(1), newPassword: passwordSchema });

const router = Router();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });

// Signup route
router.post("/create-account", validateBody(signupSchema), createUserAccount);

// Forgot password and reset password
router.post("/forgot-password", validateBody(resetRequestSchema), requestPasswordReset);
router.post("/reset-password", validateBody(resetSchema), resetPassword);

// Email verification
router.get("/verify-email", verifyEmail);

// Authentication and user management routes
router.post("/login", validateBody(loginSchema), emailLogin);
// Silent session refresh – cookie only
// router.post("/refresh", requireAuth, refreshSession);
router.get("/", requireWorkspaceAuth, getUsers); // Requires workspace context
router.get("/me", requireAuth, getCurrentUser);

// Workspace settings routes (all require workspace context)
router.get("/workspace/max-agent-steps", requireWorkspaceAuth, getWorkspaceMaxAgentSteps);

// Workspace-wide tests
router.post("/workspace/run-tests", requireWorkspaceAuth, runWorkspaceTests);
router.patch("/workspace/tests/pause", requireWorkspaceAuth, pauseWorkspaceTests);
router.patch("/workspace/tests/resume", requireWorkspaceAuth, resumeWorkspaceTests);
router.patch("/workspace/tests/stop", requireWorkspaceAuth, stopWorkspaceTests);

// Workspace settings routes (all require workspace context)
router.put("/workspace", requireWorkspaceAuth, updateWorkspace);
router.get("/workspace/admin", requireWorkspaceAuth, getWorkspaceAdmin);

// Password helpers
router.get("/me/has-password", requireAuth, hasPassword);
router.post("/change-password", requireAuth, validateBody(changePasswordSchema), changePassword);

// Irreversible account & data deletion – must come before the generic ':id' routes
router.delete("/actual-delete", requireAuth, actualDeleteUser);

// Generic user routes
router.put("/:id", requireAuth, validateParams(idParamSchema), updateUser);
router.delete("/:id", requireWorkspaceAuth, validateParams(idParamSchema), deleteUser); // Requires workspace context
router.post("/invite", requireWorkspaceAuth, validateBody(inviteSchema), inviteUser); // Now requires workspace context
router.post("/accept-invite", acceptInvite);
router.post("/join-workspace", requireAuth, joinWorkspaceViaInvite); // For existing users to join workspaces
router.post("/seamless-join-workspace", seamlessJoinWorkspace); // No auth required - handles it internally

// Google OAuth routes
router.get("/auth/google", startGoogleAuth);
router.get("/auth/google/callback", handleGoogleCallback);

export default router; 