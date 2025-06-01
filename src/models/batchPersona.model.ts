import mongoose, { Schema, Document } from "mongoose";

export interface IBatchPersona extends Document {
  name: string;
  description: string;
  personas: mongoose.Types.ObjectId[]; // References to Persona documents
  generationParams?: Record<string, any>;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const BatchPersonaSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    personas: [{ type: Schema.Types.ObjectId, ref: "Persona", required: true }],
    generationParams: { type: Schema.Types.Mixed },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IBatchPersona>("BatchPersona", BatchPersonaSchema); 