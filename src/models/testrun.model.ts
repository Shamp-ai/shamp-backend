import mongoose, { Schema, Document } from "mongoose";

export type TestRunStatus = "pending" | "running" | "succeeded" | "failed" | "cancelled";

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
  laminarSessionUrl?: string;
  laminarTraceId?: string;
  agentState?: any;
  storageState?: any;
  scheduledFor?: Date;
  parentScheduleId?: mongoose.Types.ObjectId;
  analysis?: any;
}

const TestRunSchema: Schema = new Schema(
  {
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    persona: { type: Schema.Types.ObjectId, ref: "Persona" },
    status: { type: String, enum: ["pending", "running", "succeeded", "failed", "cancelled"], required: true },
    artifacts: [{ type: Schema.Types.ObjectId, ref: "Artifact" }],
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    error: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    laminarSessionUrl: { type: String },
    laminarTraceId: { type: String },
    agentState: { type: Schema.Types.Mixed },
    storageState: { type: Schema.Types.Mixed },
    scheduledFor: { type: Date },
    parentScheduleId: { type: Schema.Types.ObjectId, ref: "TestSchedule" },
    analysis: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

export default mongoose.model<ITestRun>("TestRun", TestRunSchema); 