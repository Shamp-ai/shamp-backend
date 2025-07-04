import { Router } from "express";
import multer from 'multer';
import {
  createPersona,
  getPersonas,
  getPersona,
  updatePersona,
  deletePersona,
  uploadPersonaDocument,
  getPersonasCount
} from "../controllers/persona.controller";
import { requireAuth, requireWorkspaceAuth } from "../middleware/auth";

const router = Router();
const upload = multer();

// Get total personas count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getPersonasCount);
// Upload persona document (PDF, DOCX, CSV)
router.post("/upload-doc", requireAuth, upload.single('file'), uploadPersonaDocument);
// Create a new persona
router.post("/", requireAuth, createPersona);
// Get all personas (requires workspace context)
router.get("/", requireWorkspaceAuth, getPersonas);
// Get a single persona by ID (requires workspace context)
router.get("/:id", requireWorkspaceAuth, getPersona);
// Update a persona (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, updatePersona);
// Delete a persona (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, deletePersona);

export default router; 