import { Router } from "express";
import { createTest } from "../controllers/test.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// Create a new test
router.post("/", requireAuth, createTest);

export default router; 