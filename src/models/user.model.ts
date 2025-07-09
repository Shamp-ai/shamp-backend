import mongoose, { Schema, Document } from "mongoose";

export type UserRole = "admin" | "member";

export interface IUser extends Document {
  email: string;
  password?: string;
  provider: "google" | "email";
  role: UserRole; // @deprecated - will be removed in favor of workspace-based roles
  firstName: string;
  lastName: string;
  profilePicture?: string;
  invitedBy?: mongoose.Types.ObjectId | null; // @deprecated - will be removed in favor of workspace memberships
  emailVerified?: boolean;
  verificationToken?: string;
  resetPasswordToken?: string;
  defaultWorkspace?: mongoose.Types.ObjectId; // User's default workspace for UI context
  // Add other fields as needed
}

const UserSchema = new Schema<IUser>({
  email: { type: String, required: true, unique: true },
  password: { type: String },
  provider: { type: String, enum: ["google", "email"], required: true },
  role: { type: String, enum: ["admin", "member"], default: "admin" }, // @deprecated
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  profilePicture: { type: String },
  invitedBy: { type: Schema.Types.ObjectId, ref: "User", default: null }, // @deprecated
  emailVerified: { type: Boolean, default: false },
  verificationToken: { type: String },
  resetPasswordToken: { type: String },
  defaultWorkspace: { type: Schema.Types.ObjectId, ref: "Workspace" },
});

export default mongoose.model<IUser>("User", UserSchema); 