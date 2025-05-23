import mongoose, { Schema, Document } from "mongoose";

export type PreferredDevice = "Desktop" | "Tablet" | "Mobile";

export interface IPersona extends Document {
  name: string;
  description: string;
  goals?: string[];
  frustrations?: string[];
  traits?: Record<string, any> | string[];
  background?: string;
  preferredDevices?: PreferredDevice[];
  createdBy: mongoose.Types.ObjectId;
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
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IPersona>("Persona", PersonaSchema); 