import mongoose, { Schema, Document } from "mongoose";

export interface IProject extends Document {
  name: string;
  createdBy: mongoose.Types.ObjectId;
  workspace: mongoose.Types.ObjectId; // Which workspace this project belongs to
  description?: string;
  url: string;
  authCredentials?: Record<string, string>;
  paymentCredentials?: Record<string, string>;
  trashed?: boolean;
  createdAt: Date;
  updatedAt: Date;
  previewImageUrl?: string;
  shortUrl?: string;
  testsRunStatus?: 'idle' | 'running' | 'paused' | 'done';
}

const ProjectSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    description: { type: String },
    url: { type: String, required: true },
    authCredentials: { type: Schema.Types.Mixed },
    paymentCredentials: { type: Schema.Types.Mixed },
    trashed: { type: Boolean, default: false },
    previewImageUrl: { type: String },
    shortUrl: { type: String },
    testsRunStatus: { type: String, enum: ['idle','running','paused','done'], default: 'idle' },
  },
  { timestamps: true }
);

export default mongoose.model<IProject>("Project", ProjectSchema); 