import mongoose, { Schema, Document } from "mongoose";

/**
 * @deprecated This model will be replaced by the new Workspace model
 * Keeping for backward compatibility during migration
 */
export interface IWorkspaceSettings extends Document {
  adminId: mongoose.Types.ObjectId; // root admin user id that owns the workspace
  maxAgentStepsDefault: number; // 50–150
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceSettingsSchema: Schema = new Schema(
  {
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    maxAgentStepsDefault: { type: Number, default: 50, min: 50, max: 150 },
  },
  { timestamps: true }
);

export default mongoose.model<IWorkspaceSettings>("WorkspaceSettings", WorkspaceSettingsSchema); 