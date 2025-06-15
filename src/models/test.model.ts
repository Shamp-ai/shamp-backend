import mongoose, { Schema, Document } from "mongoose";

export interface ITest extends Document {
  name: string;
  description: string;
  project: mongoose.Types.ObjectId;
  personas: mongoose.Types.ObjectId[];
  createdBy: mongoose.Types.ObjectId;
  runs: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
  trashed?: boolean;
  analysis?: Array<{
    result: any;
    createdAt: Date;
    triggeredBy?: mongoose.Types.ObjectId;
  }>;
  persona?: mongoose.Types.ObjectId;
}

const TestSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    personas: [{ type: Schema.Types.ObjectId, ref: "Persona", required: true }],
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    runs: [{ type: Schema.Types.ObjectId, ref: "TestRun" }],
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

TestSchema.virtual('persona').get(function (this: any) {
  return Array.isArray(this.personas) && this.personas.length > 0 ? this.personas[0] : undefined;
});

export default mongoose.model<ITest>("Test", TestSchema); 