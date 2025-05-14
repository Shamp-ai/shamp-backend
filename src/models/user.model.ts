import mongoose, { Schema, Document } from "mongoose";

export type UserRole = "admin" | "member";

export interface IUser extends Document {
  email: string;
  password?: string;
  provider: "google" | "email";
  role: UserRole;
  firstName: string;
  lastName: string;
  profilePicture?: string;
  // Add other fields as needed
}

const UserSchema = new Schema<IUser>({
  email: { type: String, required: true, unique: true },
  password: { type: String },
  provider: { type: String, enum: ["google", "email"], required: true },
  role: { type: String, enum: ["admin", "member"], default: "member" },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  profilePicture: { type: String },
});

export default mongoose.model<IUser>("User", UserSchema); 