"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.deletePersona = exports.updatePersona = exports.getPersona = exports.getPersonas = exports.createPersona = void 0;
const persona_model_1 = __importDefault(require("../models/persona.model"));
// Create a new persona
const createPersona = async (req, res) => {
    try {
        const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
        if (!name || !description) {
            return res.status(400).json({ error: "Persona name and description are required." });
        }
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const persona = await persona_model_1.default.create({
            name,
            description,
            goals,
            frustrations,
            traits,
            background,
            preferredDevices,
            gender,
            createdBy: req.user._id,
        });
        res.status(201).json(persona);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.createPersona = createPersona;
// Get all personas (admin and members: all)
const getPersonas = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const personas = await persona_model_1.default.find();
        res.json(personas);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getPersonas = getPersonas;
// Get a single persona by ID (admin and members: any)
const getPersona = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const persona = await persona_model_1.default.findById(req.params.id);
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        res.json(persona);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.getPersona = getPersona;
// Update a persona (admin and members: any)
const updatePersona = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const persona = await persona_model_1.default.findById(req.params.id);
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
        if (name !== undefined)
            persona.name = name;
        if (description !== undefined)
            persona.description = description;
        if (goals !== undefined)
            persona.goals = goals;
        if (frustrations !== undefined)
            persona.frustrations = frustrations;
        if (traits !== undefined)
            persona.traits = traits;
        if (background !== undefined)
            persona.background = background;
        if (preferredDevices !== undefined)
            persona.preferredDevices = preferredDevices;
        if (gender !== undefined)
            persona.gender = gender;
        await persona.save();
        res.json(persona);
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.updatePersona = updatePersona;
// Delete a persona (admin and members: any)
const deletePersona = async (req, res) => {
    try {
        if (!req.user || !req.user._id) {
            return res.status(401).json({ error: "Not authenticated" });
        }
        const persona = await persona_model_1.default.findById(req.params.id);
        if (!persona)
            return res.status(404).json({ error: "Persona not found" });
        await persona.deleteOne();
        res.json({ message: "Persona deleted" });
    }
    catch (err) {
        res.status(500).json({ error: err.message });
    }
};
exports.deletePersona = deletePersona;
