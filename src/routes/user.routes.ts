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
} from "../controllers/user.controller";
import { requireAuth, requireWorkspaceAuth } from "../middleware/auth";

const router = Router();

// Signup route
router.post("/create-account", createUserAccount);

// Forgot password and reset password
router.post("/forgot-password", requestPasswordReset);
router.post("/reset-password", resetPassword);

// Email verification
router.get("/verify-email", verifyEmail);

// Authentication and user management routes
router.post("/login", emailLogin);
router.get("/", requireWorkspaceAuth, getUsers); // Requires workspace context
router.get("/me", requireAuth, getCurrentUser);

// Workspace settings routes (all require workspace context)
router.get("/workspace/max-agent-steps", requireWorkspaceAuth, getWorkspaceMaxAgentSteps);
router.put("/workspace", requireWorkspaceAuth, updateWorkspace);
router.get("/workspace/admin", requireWorkspaceAuth, getWorkspaceAdmin);

// Password helpers
router.get("/me/has-password", requireAuth, hasPassword);
router.post("/change-password", requireAuth, changePassword);

// Irreversible account & data deletion – must come before the generic ':id' routes
router.delete("/actual-delete", requireAuth, actualDeleteUser);

// Generic user routes
router.put("/:id", requireAuth, updateUser);
router.delete("/:id", requireWorkspaceAuth, deleteUser); // Requires workspace context
router.post("/invite", requireWorkspaceAuth, inviteUser); // Now requires workspace context
router.post("/accept-invite", acceptInvite);
router.post("/join-workspace", requireAuth, joinWorkspaceViaInvite); // For existing users to join workspaces
router.post("/seamless-join-workspace", seamlessJoinWorkspace); // No auth required - handles it internally

// Google OAuth routes
router.get("/auth/google", startGoogleAuth);
router.get("/auth/google/callback", handleGoogleCallback);

export default router; 