import mongoose, { Schema, Document } from "mongoose";

export interface IProject extends Document {
  userId: mongoose.Types.ObjectId;
  name: string;
  url: string;
  credentialsSchema?: {
    type: string;
    fields: Record<string, "string" | "number" | "boolean">;
  } | null;
  credentials?: Record<string, string> | null;
}

const ProjectSchema = new Schema<IProject>({
  userId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  name: { type: String, required: true },
  url: { type: String, required: true },
  credentialsSchema: {
    type: Object,
    default: null,
  },
  credentials: {
    type: Object,
    default: null,
  },
});

export default mongoose.model<IProject>("Project", ProjectSchema); 