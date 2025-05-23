import { Request, Response } from "express";
import Persona from "../models/persona.model";

// Create a new persona
export const createPersona = async (req: Request, res: Response) => {
  try {
    const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
    if (!name || !description) {
      return res.status(400).json({ error: "Persona name and description are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.create({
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
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all personas (admin: all, member: own)
export const getPersonas = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    let personas;
    if (req.user.role === "admin") {
      personas = await Persona.find();
    } else {
      personas = await Persona.find({ createdBy: req.user._id });
    }
    res.json(personas);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get a single persona by ID (admin: any, member: own)
export const getPersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.findById(req.params.id);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    if (req.user.role !== "admin" && String(persona.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ error: "Forbidden: Not your persona" });
    }
    res.json(persona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a persona (admin: any, member: own)
export const updatePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.findById(req.params.id);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    if (req.user.role !== "admin" && String(persona.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ error: "Forbidden: Not your persona" });
    }
    const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
    if (name !== undefined) persona.name = name;
    if (description !== undefined) persona.description = description;
    if (goals !== undefined) persona.goals = goals;
    if (frustrations !== undefined) persona.frustrations = frustrations;
    if (traits !== undefined) persona.traits = traits;
    if (background !== undefined) persona.background = background;
    if (preferredDevices !== undefined) persona.preferredDevices = preferredDevices;
    if (gender !== undefined) persona.gender = gender;
    await persona.save();
    res.json(persona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a persona (admin: any, member: own)
export const deletePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.findById(req.params.id);
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    if (req.user.role !== "admin" && String(persona.createdBy) !== String(req.user._id)) {
      return res.status(403).json({ error: "Forbidden: Not your persona" });
    }
    await persona.deleteOne();
    res.json({ message: "Persona deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 