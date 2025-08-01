import mongoose, { Schema, Document } from "mongoose";

export interface IWorkspace extends Document {
  name: string;
  description?: string;
  ownerId: mongoose.Types.ObjectId; // Root admin who owns this workspace
  maxAgentStepsDefault: number; // 50–150, moved from workspaceSettings
  testsRunStatus?: 'idle' | 'running' | 'paused' | 'done';
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    maxAgentStepsDefault: { type: Number, default: 50, min: 50, max: 150 },
    testsRunStatus: { type: String, enum: ['idle','running','paused','done'], default: 'idle' },
  },
  { timestamps: true }
);

// Ensure workspace names are unique per owner
WorkspaceSchema.index({ ownerId: 1, name: 1 }, { unique: true });

export default mongoose.model<IWorkspace>("Workspace", WorkspaceSchema); 