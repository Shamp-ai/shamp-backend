import mongoose, { Schema, Document } from "mongoose";

export type ArtifactType = "session" | "screenshot" | "log";

export interface IArtifact extends Document {
  test: mongoose.Types.ObjectId;
  type: ArtifactType;
  url: string;
  metadata?: Record<string, any>;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const ArtifactSchema: Schema = new Schema(
  {
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    type: { type: String, enum: ["session", "screenshot", "log"], required: true },
    url: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<IArtifact>("Artifact", ArtifactSchema); 