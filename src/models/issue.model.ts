import mongoose, { Schema, Document } from "mongoose";

export interface IRunIssues extends Document {
  testRun: mongoose.Types.ObjectId;
  test?: mongoose.Types.ObjectId;
  testName?: string;
  persona?: mongoose.Types.ObjectId;
  personaName?: string;
  uiIssues?: string[];
  accessibilityIssues?: string[];
  copyIssues?: string[];
  interactionIssues?: string[];
  contextConfusion?: string[];
  resolved?: boolean;
  workspace?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const RunIssuesSchema: Schema = new Schema(
  {
    testRun: { type: Schema.Types.ObjectId, ref: "TestRun", required: true, unique: true },
    test: { type: Schema.Types.ObjectId, ref: "Test" },
    persona: { type: Schema.Types.ObjectId, ref: "Persona" },
    testName: { type: String },
    personaName: { type: String },
    uiIssues: { type: [String], default: [] },
    accessibilityIssues: { type: [String], default: [] },
    copyIssues: { type: [String], default: [] },
    interactionIssues: { type: [String], default: [] },
    contextConfusion: { type: [String], default: [] },
    resolved: { type: Boolean, default: false },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  },
  { timestamps: true }
);

export default mongoose.model<IRunIssues>("RunIssues", RunIssuesSchema); 