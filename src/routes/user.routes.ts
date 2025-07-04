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
  startGoogleAuth,
  handleGoogleCallback,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  hasPassword,
  changePassword,
  getWorkspaceMaxAgentSteps,
  updateWorkspaceMaxAgentSteps,
  getWorkspaceAdmin,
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
router.put("/:id", requireAuth, updateUser);
router.delete("/:id", requireWorkspaceAuth, deleteUser); // Requires workspace context
router.post("/invite", requireWorkspaceAuth, inviteUser); // Now requires workspace context
router.post("/accept-invite", acceptInvite);
router.post("/join-workspace", requireAuth, joinWorkspaceViaInvite); // For existing users to join workspaces

// Google OAuth routes
router.get("/auth/google", startGoogleAuth);
router.get("/auth/google/callback", handleGoogleCallback);

// Password helpers
router.get("/me/has-password", requireAuth, hasPassword);
router.post("/change-password", requireAuth, changePassword);

// Workspace settings routes (all require workspace context)
router.get("/workspace/max-agent-steps", requireWorkspaceAuth, getWorkspaceMaxAgentSteps);
router.put("/workspace/max-agent-steps", requireWorkspaceAuth, updateWorkspaceMaxAgentSteps);
router.get("/workspace/admin", requireWorkspaceAuth, getWorkspaceAdmin);

export default router; 