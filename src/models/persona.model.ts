import mongoose, { Schema, Document } from "mongoose";

export type PreferredDevice = "Desktop" | "Tablet" | "Mobile";
export type Gender = "Male" | "Female" | "Prefer not to say";

export interface IPersona extends Document {
  name: string;
  description: string;
  goals?: string[];
  frustrations?: string[];
  traits?: Record<string, any> | string[];
  background?: string;
  preferredDevices?: PreferredDevice[];
  gender?: Gender;
  createdBy: mongoose.Types.ObjectId;
  avatarUrl?: string;
  agentProfileId?: string;
  project?: mongoose.Types.ObjectId;
  // ElevenLabs integration fields
  elevenLabsVoiceId?: string;
  elevenLabsVoiceSettings?: {
    stability?: number;
    similarity_boost?: number;
    style?: number;
  };
  elevenLabsVoiceHash?: string;
  workspace: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PersonaSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    goals: [{ type: String }],
    frustrations: [{ type: String }],
    traits: { type: Schema.Types.Mixed },
    background: { type: String },
    preferredDevices: [{ type: String, enum: ["Desktop", "Tablet", "Mobile"] }],
    gender: { type: String, enum: ["Male", "Female", "Prefer not to say"], required: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    avatarUrl: { type: String },
    agentProfileId: { type: String },
    project: { type: Schema.Types.ObjectId, ref: "Project" },
    elevenLabsVoiceId: { type: String },
    elevenLabsVoiceSettings: {
      stability: { type: Number, min: 0, max: 1 },
      similarity_boost: { type: Number, min: 0, max: 1 },
      style: { type: Number, min: 0, max: 1 },
    },
    elevenLabsVoiceHash: { type: String },
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IPersona>("Persona", PersonaSchema); 