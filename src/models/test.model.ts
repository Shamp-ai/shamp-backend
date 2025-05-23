import mongoose, { Schema, Document } from "mongoose";

export interface ITest extends Document {
  name: string;
  description?: string;
  project: mongoose.Types.ObjectId;
  persona: mongoose.Types.ObjectId;
  artifacts: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  runs: mongoose.Types.ObjectId[];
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
    runs: [{ type: Schema.Types.ObjectId, ref: "TestRun" }],
  },
  { timestamps: true }
);

export default mongoose.model<ITest>("Test", TestSchema); 