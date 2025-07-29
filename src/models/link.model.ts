import mongoose, { Schema, Document } from 'mongoose';

export interface ILink extends Document {
  slug: string;
  originalUrl: string;
  workspace?: mongoose.Types.ObjectId;
  createdAt: Date;
}

const LinkSchema: Schema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    originalUrl: { type: String, required: true },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export default mongoose.models.Link || mongoose.model<ILink>('Link', LinkSchema); 