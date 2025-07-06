import mongoose, { Schema, Document } from "mongoose";

export interface IBatchTest extends Document {
  project: mongoose.Types.ObjectId;
  batchPersona: mongoose.Types.ObjectId;
  test: mongoose.Types.ObjectId;
  testRuns: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  workspace: mongoose.Types.ObjectId;
  trashed?: boolean;
  createdAt: Date;
  updatedAt: Date;
  analysis?: Array<{
    result: any;
    createdAt: Date;
    triggeredBy?: mongoose.Types.ObjectId;
  }>;
  status?: 'idle' | 'running' | 'paused' | 'stopped' | 'completed';
}

const BatchTestSchema: Schema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    batchPersona: { type: Schema.Types.ObjectId, ref: "BatchPersona", required: true },
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    testRuns: [{ type: Schema.Types.ObjectId, ref: "TestRun" }],
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    trashed: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['idle', 'running', 'paused', 'stopped', 'completed'],
      default: 'idle',
    },
    analysis: { type: [
      {
        result: { type: Schema.Types.Mixed },
        createdAt: { type: Date, default: Date.now },
        triggeredBy: { type: Schema.Types.ObjectId, ref: "User" },
      }
    ] },
  },
  { timestamps: true }
);

export default mongoose.model<IBatchTest>("BatchTest", BatchTestSchema); 