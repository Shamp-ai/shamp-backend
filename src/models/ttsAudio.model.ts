import mongoose, { Schema, Document } from 'mongoose';

export interface ITTSAudio extends Document {
  testRun: mongoose.Types.ObjectId;
  persona: mongoose.Types.ObjectId;
  hash: string; // hash of narration text + settings
  url: string; // Cloudinary secure URL
  createdAt: Date;
}

const TTSAudioSchema: Schema = new Schema(
  {
    testRun: { type: Schema.Types.ObjectId, ref: 'TestRun', required: true },
    persona: { type: Schema.Types.ObjectId, ref: 'Persona', required: true },
    hash: { type: String, required: true },
    url: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Ensure uniqueness so we do not store duplicates
TTSAudioSchema.index({ testRun: 1, persona: 1, hash: 1 }, { unique: true });

export default mongoose.model<ITTSAudio>('TTSAudio', TTSAudioSchema); 