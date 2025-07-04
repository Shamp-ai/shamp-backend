import mongoose, { Schema, Document } from "mongoose";

export type WorkspaceRole = "admin" | "member";

export interface IWorkspaceMembership extends Document {
  workspace: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  role: WorkspaceRole;
  invitedBy?: mongoose.Types.ObjectId | null; // Who invited them (null for workspace owner)
  joinedAt: Date;
  isActive: boolean; // Allow for soft deletion/deactivation
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceMembershipSchema: Schema = new Schema(
  {
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ["admin", "member"], required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    joinedAt: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Ensure a user can only have one active membership per workspace
WorkspaceMembershipSchema.index({ workspace: 1, user: 1 }, { unique: true });

// Index for efficient queries
WorkspaceMembershipSchema.index({ user: 1, isActive: 1 });
WorkspaceMembershipSchema.index({ workspace: 1, isActive: 1 });

export default mongoose.model<IWorkspaceMembership>("WorkspaceMembership", WorkspaceMembershipSchema); 