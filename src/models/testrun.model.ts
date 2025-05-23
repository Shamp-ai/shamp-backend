import mongoose, { Schema, Document } from "mongoose";

export type TestRunStatus = "pending" | "running" | "succeeded" | "failed" | "cancelled";

export interface ITestRun extends Document {
  test: mongoose.Types.ObjectId;
  status: TestRunStatus;
  artifacts: mongoose.Types.ObjectId[];
  startedAt: Date;
  finishedAt?: Date;
  error?: string;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const TestRunSchema: Schema = new Schema(
  {
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    status: { type: String, enum: ["pending", "running", "succeeded", "failed", "cancelled"], required: true },
    artifacts: [{ type: Schema.Types.ObjectId, ref: "Artifact" }],
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date },
    error: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export default mongoose.model<ITestRun>("TestRun", TestRunSchema); 