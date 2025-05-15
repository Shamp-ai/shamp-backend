import { Router } from "express";
import {
  createUserAccount,
  getUsers,
  updateUser,
  deleteUser,
  getCurrentUser,
  emailLogin,
  syncUser,
} from "../controllers/user.controller";
import { requireAuth } from "../middleware/auth";
import { extractBearerToken } from "../middleware/auth";

const router = Router();

// Signup route
router.post("/create-account", createUserAccount);

// TODO: Add authentication middleware
router.post("/login", emailLogin);
router.post("/sync", extractBearerToken, syncUser);
router.get("/", requireAuth, getUsers);
router.get("/me", requireAuth, getCurrentUser);
router.put("/:id", requireAuth, updateUser);
router.delete("/:id", requireAuth, deleteUser);

export default router; 