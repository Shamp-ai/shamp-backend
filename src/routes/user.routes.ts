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

// TODO: Add authentication middleware
router.post("/login", emailLogin);
router.get("/", requireAuth, getUsers);
router.get("/me", requireAuth, getCurrentUser);
router.put("/:id", requireAuth, updateUser);
router.delete("/:id", requireAuth, deleteUser);
router.post("/invite", requireAuth, inviteUser);
router.post("/accept-invite", acceptInvite);

// Google OAuth routes
router.get("/auth/google", startGoogleAuth);
router.get("/auth/google/callback", handleGoogleCallback);

// Password helpers
router.get("/me/has-password", requireAuth, hasPassword);
router.post("/change-password", requireAuth, changePassword);

// Workspace settings routes
router.get("/workspace/max-agent-steps", requireAuth, getWorkspaceMaxAgentSteps);
router.put("/workspace/max-agent-steps", requireAuth, updateWorkspaceMaxAgentSteps);
router.get("/workspace/admin", requireAuth, getWorkspaceAdmin);

export default router; 