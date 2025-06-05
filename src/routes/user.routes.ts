import { Router } from "express";
import {
  createUserAccount,
  getUsers,
  updateUser,
  deleteUser,
  getCurrentUser,
  emailLogin,
  syncUser,
  inviteUser,
  acceptInvite,
  startGoogleAuth,
  handleGoogleCallback,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
} from "../controllers/user.controller";
import { requireAuth } from "../middleware/auth";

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
router.post("/sync", syncUser);
router.get("/", requireAuth, getUsers);
router.get("/me", requireAuth, getCurrentUser);
router.put("/:id", requireAuth, updateUser);
router.delete("/:id", requireAuth, deleteUser);
router.post("/invite", requireAuth, inviteUser);
router.post("/accept-invite", acceptInvite);

// Google OAuth routes
router.get("/auth/google", startGoogleAuth);
router.get("/auth/google/callback", handleGoogleCallback);

export default router; 