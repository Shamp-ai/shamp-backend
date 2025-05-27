import mongoose, { Schema, Document } from "mongoose";

export type ArtifactType = "recording" | "screenshot" | "step";

export interface IArtifact extends Document {
  testRun: mongoose.Types.ObjectId;
  type: ArtifactType; // 'screenshot', 'recording', or 'step'
  url?: string; // For screenshots and recordings
  steps?: Array<{
    id: string;
    step: number;
    evaluation_previous_goal?: string;
    next_goal?: string;
    url?: string;
  }>;
  screenshots?: string[];
  recordings?: string[];
  metadata?: Record<string, any>;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  source?: string; // e.g., 'browseruse'
}

const StepSchema = new Schema(
  {
    id: { type: String },
    step: { type: Number },
    evaluation_previous_goal: { type: String },
    next_goal: { type: String },
    url: { type: String },
  },
  { _id: false }
);

const ArtifactSchema: Schema = new Schema(
  {
    testRun: { type: Schema.Types.ObjectId, ref: "TestRun", required: true },
    type: { type: String, enum: ["recording", "screenshot", "step"], required: true },
    url: { type: String }, // For screenshots and recordings
    steps: { type: [StepSchema] },
    screenshots: { type: [String] },
    recordings: { type: [String] },
    metadata: { type: Schema.Types.Mixed },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    source: { type: String }, // e.g., 'browseruse'
  },
  { timestamps: true }
);

export default mongoose.model<IArtifact>("Artifact", ArtifactSchema); 