import { Router } from "express";
import { searchTests, searchNames } from "../controllers/search.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// GET /api/search?q=... - vector search over tests
router.get("/", requireAuth, searchTests);

// Name-based search across multiple collections
router.get("/names", requireAuth, searchNames);

export default router; 