"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const persona_controller_1 = require("../controllers/persona.controller");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Create a new persona
router.post("/", auth_1.requireAuth, persona_controller_1.createPersona);
// Get all personas (admin: all, member: own)
router.get("/", auth_1.requireAuth, persona_controller_1.getPersonas);
// Get a single persona by ID
router.get("/:id", auth_1.requireAuth, persona_controller_1.getPersona);
// Update a persona
router.patch("/:id", auth_1.requireAuth, persona_controller_1.updatePersona);
// Delete a persona
router.delete("/:id", auth_1.requireAuth, persona_controller_1.deletePersona);
exports.default = router;
