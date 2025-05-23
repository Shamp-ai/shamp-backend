import { Router } from "express";
import {
  createPersona,
  getPersonas,
  getPersona,
  updatePersona,
  deletePersona,
} from "../controllers/persona.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

// Create a new persona
router.post("/", requireAuth, createPersona);
// Get all personas (admin: all, member: own)
router.get("/", requireAuth, getPersonas);
// Get a single persona by ID
router.get("/:id", requireAuth, getPersona);
// Update a persona
router.patch("/:id", requireAuth, updatePersona);
// Delete a persona
router.delete("/:id", requireAuth, deletePersona);

export default router; 