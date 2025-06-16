import mongoose, { Schema, Document } from "mongoose";

export interface IUxUiBestPractice extends Document {
  title: string;
  content: string;
  embedding: number[];
  timestamp: Date;
}

const UxUiBestPracticeSchema = new Schema({
  title: { type: String, required: true },
  content: { type: String, required: true },
  embedding: { type: [Number], required: true },
  timestamp: { type: Date, default: Date.now }
});

export default mongoose.model<IUxUiBestPractice>("UxUiBestPractice", UxUiBestPracticeSchema); 