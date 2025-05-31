import mongoose, { Schema, Document } from "mongoose";

export interface IProject extends Document {
  name: string;
  createdBy: mongoose.Types.ObjectId;
  description?: string;
  url: string;
  testCredentials?: Record<string, string>;
  trashed?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    description: { type: String },
    url: { type: String, required: true },
    testCredentials: { type: Schema.Types.Mixed },
    trashed: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model<IProject>("Project", ProjectSchema); 