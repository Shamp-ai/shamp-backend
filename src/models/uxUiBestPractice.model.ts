import mongoose, { Schema, Document } from "mongoose";

export interface IUxUiBestPractice extends Document {
  title: string;
  description: string;
  quote?: string;
  url?: string;
  content?: string;
  embedding: number[];
  timestamp: Date;
}

const UxUiBestPracticeSchema = new Schema({
  title: { type: String, required: true },
  description: { type: String, required: true },
  quote: { type: String },
  url: { type: String },
  content: { type: String },
  embedding: { type: [Number], required: true },
  timestamp: { type: Date, default: Date.now }
});

export default mongoose.model<IUxUiBestPractice>("UxUiBestPractice", UxUiBestPracticeSchema); 