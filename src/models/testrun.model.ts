import mongoose, { Schema, Document } from "mongoose";

export type TestRunStatus = "pending" | "running" | "paused" | "succeeded" | "failed" | "cancelled";

export interface ITestRun extends Document {
  test: mongoose.Types.ObjectId;
  persona?: mongoose.Types.ObjectId;
  status: TestRunStatus;
  artifacts: mongoose.Types.ObjectId[];
  startedAt: Date;
  finishedAt?: Date;
  error?: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  agentState?: any;
  storageState?: any;
  scheduledFor?: Date;
  parentScheduleId?: mongoose.Types.ObjectId;
  analysis?: any;
  // Browser Use integration fields
  browserUseTaskId?: string;
  browserUseProfileId?: string;
  browserUseLiveUrl?: string;
  browserUseOutput?: string;
  browserUseSteps?: any[];
  browserUseBrowserData?: any;
  browserUseStatus?: string;
  browserUseCreatedAt?: Date;
  browserUseFinishedAt?: Date;
  stepsWithScreenshots?: Array<any>;
  trashed?: boolean;
  workspace: mongoose.Types.ObjectId;
}

const TestRunSchema: Schema = new Schema(
  {
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    persona: { type: Schema.Types.ObjectId, ref: "Persona" },
    status: { type: String, enum: ["pending", "running", "paused", "succeeded", "failed", "cancelled"], required: true },
    artifacts: [{ type: Schema.Types.ObjectId, ref: "Artifact" }],
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    error: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    agentState: { type: Schema.Types.Mixed },
    storageState: { type: Schema.Types.Mixed },
    scheduledFor: { type: Date },
    parentScheduleId: { type: Schema.Types.ObjectId, ref: "TestSchedule" },
    analysis: { type: Schema.Types.Mixed },
    // Browser Use integration fields
    browserUseTaskId: { type: String },
    browserUseProfileId: { type: String },
    browserUseLiveUrl: { type: String },
    browserUseOutput: { type: String },
    browserUseSteps: { type: [Schema.Types.Mixed] },
    browserUseBrowserData: { type: Schema.Types.Mixed },
    browserUseStatus: { type: String, enum: ["running", "paused", "finished", "stopped"] },
    browserUseCreatedAt: { type: Date },
    browserUseFinishedAt: { type: Date },
    stepsWithScreenshots: { type: [Schema.Types.Mixed] },
    trashed: { type: Boolean, default: false },
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
  },
  { timestamps: true }
);

// Indexes for optimized count queries
TestRunSchema.index({ test: 1, status: 1, trashed: 1 }); // Compound index for count queries
TestRunSchema.index({ status: 1, trashed: 1 }); // For general status filtering
TestRunSchema.index({ test: 1, trashed: 1 }); // For test-specific queries
TestRunSchema.index({ trashed: 1 }); // For trash filtering
TestRunSchema.index({ workspace: 1, trashed: 1 }); // Workspace filtering

export default mongoose.model<ITestRun>("TestRun", TestRunSchema); 