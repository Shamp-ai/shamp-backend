import mongoose, { Schema, Document } from "mongoose";

export interface IBatchTest extends Document {
  name: string;
  description?: string;
  project: mongoose.Types.ObjectId;
  batchPersona: mongoose.Types.ObjectId;
  test: mongoose.Types.ObjectId;
  testRuns: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  trashed?: boolean;
  createdAt: Date;
  updatedAt: Date;
  analysis?: Array<{
    result: any;
    createdAt: Date;
    triggeredBy?: mongoose.Types.ObjectId;
  }>;
}

const BatchTestSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String },
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    batchPersona: { type: Schema.Types.ObjectId, ref: "BatchPersona", required: true },
    test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
    testRuns: [{ type: Schema.Types.ObjectId, ref: "TestRun" }],
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    trashed: { type: Boolean, default: false },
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