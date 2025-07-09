import { Router } from "express";
import { searchNames } from "../controllers/search.controller";
import { requireWorkspaceAuth } from "../middleware/auth";

const router = Router();


// Name-based search across multiple collections (requires workspace context)
router.get("/names", requireWorkspaceAuth, searchNames);

export default router; 