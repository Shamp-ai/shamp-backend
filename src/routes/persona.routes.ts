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
import { validateBody, validateParams } from "../middleware/validate";
import { z } from "zod";

const PreferredDeviceEnum = z.enum(["Desktop", "Tablet", "Mobile"]);

const personaSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  goals: z.array(z.string()).optional(),
  frustrations: z.array(z.string()).optional(),
  traits: z.union([z.record(z.string(), z.any()), z.array(z.string())]).optional(),
  background: z.string().optional(),
  preferredDevices: z.array(PreferredDeviceEnum).optional(),
  gender: z.enum(["Male", "Female", "Prefer not to say"]).optional(),
});

const personaUpdateSchema = personaSchema.partial().extend({
  regenerateAvatar: z.boolean().optional(),
});

const router = Router();
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = z.object({ id: z.string().regex(objectIdRegex, 'Invalid id') });
// Multer config: accept PDF, DOCX, CSV up to 5 MB
const upload = multer({
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'text/csv',
      'application/csv',
      'text/plain'
    ];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(new Error('Unsupported file type'));
  },
});

// Get total personas count (analytics - requires workspace context)
router.get("/count", requireWorkspaceAuth, getPersonasCount);
// Upload persona document (PDF, DOCX, CSV) - requires workspace context
router.post("/upload-doc", requireWorkspaceAuth, upload.single('file'), uploadPersonaDocument);
// Create a new persona - requires workspace context
router.post("/", requireWorkspaceAuth, validateBody(personaSchema), createPersona);
// Get all personas (requires workspace context)
router.get("/", requireWorkspaceAuth, getPersonas);
// Get a single persona by ID (requires workspace context)
router.get("/:id", requireWorkspaceAuth, validateParams(idParamSchema), getPersona);
// Update a persona (requires workspace context)
router.patch("/:id", requireWorkspaceAuth, validateParams(idParamSchema), validateBody(personaUpdateSchema), updatePersona);
// Delete a persona (requires workspace context)
router.delete("/:id", requireWorkspaceAuth, validateParams(idParamSchema), deletePersona);
// Stop/cancel an in-progress persona creation (requires workspace context)
router.post("/:id/stop", requireWorkspaceAuth, validateParams(idParamSchema), cancelPersonaCreation);

export default router; 