import { Router } from "express";
import { createTest, updateTest } from "../controllers/test.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// Create a new test
router.post("/", requireAuth, createTest);

// Update a test
router.patch("/:id", requireAuth, updateTest);

export default router; 