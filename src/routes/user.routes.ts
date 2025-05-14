import { Router } from "express";
import {
  createUserAccount,
  getUsers,
  getUserById,
  updateUser,
  deleteUser,
  getCurrentUser,
  emailLogin,
  syncUser,
} from "../controllers/user.controller";

const router = Router();

// Signup route
router.post("/create-account", createUserAccount);

// TODO: Add authentication middleware
router.post("/login", emailLogin);
router.post("/sync", syncUser);
router.post("/", createUserAccount);
router.get("/", getUsers);
router.get("/me", getCurrentUser);
router.get("/:id", getUserById);
router.put("/:id", updateUser);
router.delete("/:id", deleteUser);

export default router; 