import mongoose, { Schema, Document } from "mongoose";

export type ArtifactType = "session" | "screenshot" | "log" | "step";

export interface IArtifact extends Document {
  testRun: mongoose.Types.ObjectId;
  type: ArtifactType;
  url?: string;
  text?: string;
  screenshot?: string;
  step?: number | string;
  metadata?: Record<string, any>;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ArtifactSchema: Schema = new Schema(
  {
    testRun: { type: Schema.Types.ObjectId, ref: "TestRun", required: true },
    type: { type: String, enum: ["session", "screenshot", "log", "step"], required: true },
    url: { type: String },
    text: { type: String },
    screenshot: { type: String },
    step: { type: Schema.Types.Mixed },
    metadata: { type: Schema.Types.Mixed },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IArtifact>("Artifact", ArtifactSchema); 