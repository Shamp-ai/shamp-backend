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
import { requireAuth } from "../middleware/auth";

const router = Router();
const upload = multer();

// Get total personas count (analytics)
router.get("/count", requireAuth, getPersonasCount);
// Upload persona document (PDF, DOCX, CSV)
router.post("/upload-doc", requireAuth, upload.single('file'), uploadPersonaDocument);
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