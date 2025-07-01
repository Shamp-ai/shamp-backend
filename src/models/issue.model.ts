import mongoose, { Schema, Document } from "mongoose";

export interface IRunIssues extends Document {
  testRun: mongoose.Types.ObjectId;
  test?: mongoose.Types.ObjectId;
  persona?: mongoose.Types.ObjectId;
  uiIssues?: string[];
  accessibilityIssues?: string[];
  copyIssues?: string[];
  interactionIssues?: string[];
  contextConfusion?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const RunIssuesSchema: Schema = new Schema(
  {
    testRun: { type: Schema.Types.ObjectId, ref: "TestRun", required: true, unique: true },
    test: { type: Schema.Types.ObjectId, ref: "Test" },
    persona: { type: Schema.Types.ObjectId, ref: "Persona" },
    uiIssues: { type: [String], default: [] },
    accessibilityIssues: { type: [String], default: [] },
    copyIssues: { type: [String], default: [] },
    interactionIssues: { type: [String], default: [] },
    contextConfusion: { type: [String], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model<IRunIssues>("RunIssues", RunIssuesSchema); 