import mongoose, { Schema, Document } from "mongoose";

export type TestStatus = "pending" | "running" | "completed" | "failed";

export interface ITest extends Document {
  name: string;
  description?: string;
  project: mongoose.Types.ObjectId;
  persona: mongoose.Types.ObjectId;
  artifacts: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  status: TestStatus;
  createdAt: Date;
  updatedAt: Date;
}

const TestSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String },
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    persona: { type: Schema.Types.ObjectId, ref: "Persona", required: true },
    artifacts: [{ type: Schema.Types.ObjectId, ref: "Artifact" }],
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["pending", "running", "completed", "failed"], default: "pending" },
  },
  { timestamps: true }
);

export default mongoose.model<ITest>("Test", TestSchema); 