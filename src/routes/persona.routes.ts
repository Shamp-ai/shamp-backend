import { Router } from "express";
import multer from 'multer';
import {
  createPersona,
  getPersonas,
  getPersona,
  updatePersona,
  deletePersona,
  cancelPersonaCreation,
  uploadPersonaDocument,
  getPersonasCount
} from "../controllers/persona.controller";
import { requireWorkspaceAuth } from "../middleware/auth";

const router = Router();
const upload = multer();

// Get total personas count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getPersonasCount);
// Upload persona document (PDF, DOCX, CSV) - requires workspace context
router.post("/upload-doc", requireWorkspaceAuth, upload.single('file'), uploadPersonaDocument);
// Create a new persona - requires workspace context
router.post("/", requireWorkspaceAuth, createPersona);
// Get all personas (requires workspace context)
router.get("/", requireWorkspaceAuth, getPersonas);
// Get a single persona by ID (requires workspace context)
router.get("/:id", requireWorkspaceAuth, getPersona);
// Update a persona (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, updatePersona);
// Delete a persona (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, deletePersona);
// Stop/cancel an in-progress persona creation (requires workspace context)
router.post("/:id/stop", requireWorkspaceAuth, cancelPersonaCreation);

export default router; 