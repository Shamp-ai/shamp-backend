import { Request, Response } from "express";
import Persona from "../models/persona.model";
import User from '../models/user.model';
import { extractPersonasFromFile } from '../services/persona.service';
import { DicebearService } from '../services/dicebear.service';
import { CloudinaryService } from '../services/cloudinary.service';
import { capitalizeName } from "../utils/validation";

// Create a new persona
export const createPersona = async (req: Request, res: Response) => {
  try {
    const { name, description, goals, frustrations, traits, background, preferredDevices, gender } = req.body;
    const capitalizedName = capitalizeName(name);
    if (!capitalizedName || !description) {
      return res.status(400).json({ error: "Persona name and description are required." });
    }
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    // Invalidate cache for this admin group (REMOVED)
    // const requestingUser = await User.findById(req.user._id);
    // if (requestingUser) {
    //   const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    //   cache.del(`personas:${adminId}`);
    // }

    // 1. Generate avatar SVG with DiceBear
    const personaData = { name: capitalizedName, gender, traits, background, description, goals, frustrations, preferredDevices };
    const avatarSvg = await DicebearService.generateAvatarSvg(personaData);

    // 2. Upload SVG to Cloudinary
    let avatarUrl = '';
    try {
      avatarUrl = await CloudinaryService.uploadAvatarSvg(avatarSvg, capitalizedName.replace(/\s+/g, '_').toLowerCase() + '_' + Date.now());
    } catch (uploadErr) {
      // If upload fails, continue without avatar
      avatarUrl = '';
    }

    // 3. Create persona with avatarUrl
    const persona = await Persona.create({
      name: capitalizedName,
      description,
      goals,
      frustrations,
      traits,
      background,
      preferredDevices,
      gender,
      createdBy: req.user._id,
      avatarUrl,
    });
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:created', persona);
    }
    res.status(201).json(persona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get all personas (admin and members: all)
export const getPersonas = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    // const cacheKey = `personas:${adminId}`;
    // const cached = cache.get(cacheKey);
    // if (cached) {
    //   return res.json(cached);
    // }
    const allPersonas = await Persona.find().sort({ createdAt: -1 }).populate('createdBy');
    const accessiblePersonas = [];
    for (const persona of allPersonas) {
      const creator = persona.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          accessiblePersonas.push(persona);
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          accessiblePersonas.push(persona);
        }
      }
    }
    // cache.set(cacheKey, accessiblePersonas);
    res.json(accessiblePersonas);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Get a single persona by ID (admin and members: any)
export const getPersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    // const adminId = requestingUser.invitedBy ? requestingUser.invitedBy.toString() : requestingUser._id.toString();
    // const cacheKey = `persona:${adminId}:${req.params.id}`;
    // const cached = cache.get(cacheKey);
    // if (cached) {
    //   return res.json(cached);
    // }
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    const creator = persona.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    if (!requestingUser.invitedBy) {
      // Requester is admin
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      // Requester is member
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    // cache.set(cacheKey, persona);
    res.json(persona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Update a persona (admin and members: any)
export const updatePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    const creator = persona.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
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
    // Invalidate cache for this admin group and this persona (REMOVED)
    // cache.del(`personas:${owningAdminId}`);
    // cache.del(`persona:${owningAdminId}:${req.params.id}`);
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:updated', persona);
    }
    res.json(persona);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

// Delete a persona (admin and members: any)
export const deletePersona = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const persona = await Persona.findById(req.params.id).populate('createdBy');
    if (!persona) return res.status(404).json({ error: "Persona not found" });
    const creator = persona.createdBy as any;
    let owningAdminId;
    if (!creator.invitedBy) {
      owningAdminId = creator._id.toString();
    } else {
      owningAdminId = creator.invitedBy.toString();
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    if (!requestingUser.invitedBy) {
      if (requestingUser._id.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    } else {
      if (requestingUser.invitedBy.toString() !== owningAdminId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
    }
    // Delete avatar from Cloudinary if exists
    if (persona.avatarUrl) {
      try {
        // Extract public ID from Cloudinary URL
        const matches = persona.avatarUrl.match(/\/personas\/([^\.\/]+)\./);
        if (matches && matches[1]) {
          const publicId = `personas/${matches[1]}`;
          await CloudinaryService.deleteAvatar(publicId);
        }
      } catch (err) {
        // Log error but continue deletion
        console.error('Failed to delete avatar from Cloudinary:', err);
      }
    }
    await persona.deleteOne();
    // Invalidate cache for this admin group and this persona (REMOVED)
    // cache.del(`personas:${owningAdminId}`);
    // cache.del(`persona:${owningAdminId}:${req.params.id}`);
    // Emit Socket.IO event for real-time updates
    const io = req.app.get('io');
    if (io) {
      io.emit('persona:deleted', { _id: req.params.id });
    }
    res.json({ message: "Persona deleted" });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
};

export const uploadPersonaDocument = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    const personas = await extractPersonasFromFile(req.file.buffer, req.file.mimetype);
    if (!Array.isArray(personas) || !personas.length) {
      return res.status(400).json({ error: "No personas found in document" });
    }
    // Pre-validate and create Persona documents
    const createdPersonas = [];
    const errors = [];
    const io = req.app.get('io');
    for (const [i, p] of personas.entries()) {
      if (!p.name || !p.description) {
        errors.push({ index: i, error: 'Missing required field: name or description', persona: p });
        continue;
      }
      try {
        const persona = await Persona.create({
          name: p.name,
          description: p.description,
          goals: p.goals,
          frustrations: p.frustrations,
          traits: p.traits,
          background: p.background,
          preferredDevices: p.preferredDevices,
          gender: p.gender,
          createdBy: req.user._id,
        });
        createdPersonas.push(persona);
        // Emit real-time event for each created persona
        if (io) {
          io.emit('persona:created', persona);
        }
      } catch (err) {
        errors.push({ index: i, error: (err as Error).message, persona: p });
      }
    }
    res.status(201).json({ created: createdPersonas, errors });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 

// Get total personas count (analytics)
export const getPersonasCount = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const requestingUser = await User.findById(req.user._id);
    if (!requestingUser) {
      return res.status(401).json({ error: "User not found" });
    }
    const allPersonas = await Persona.find().populate('createdBy');
    let count = 0;
    for (const persona of allPersonas) {
      const creator = persona.createdBy as any;
      let owningAdminId;
      if (!creator.invitedBy) {
        owningAdminId = creator._id.toString();
      } else {
        owningAdminId = creator.invitedBy.toString();
      }
      if (!requestingUser.invitedBy) {
        // Requester is admin
        if (requestingUser._id.toString() === owningAdminId) {
          count++;
        }
      } else {
        // Requester is member
        if (requestingUser.invitedBy.toString() === owningAdminId) {
          count++;
        }
      }
    }
    res.json({ count });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}; 