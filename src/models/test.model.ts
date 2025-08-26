import mongoose, { Schema, Document } from "mongoose";

export interface ITest extends Document {
  name: string;
  description: string;
  descriptionBlocks?: any;
  project: mongoose.Types.ObjectId;
  workspace: mongoose.Types.ObjectId;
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
  browserViewportWidth?: number;
  browserViewportHeight?: number;
  maxAgentSteps?: number;
  embedding?: Array<number>;
  files?: Array<{ fileName: string; contentType: string; uploadedAt: Date }>;
  browserUseSessionId?: string;
}

const TestSchema: Schema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, required: true },
    descriptionBlocks: { type: Schema.Types.Mixed, required: false },
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    workspace: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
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
    browserViewportWidth: { type: Number },
    browserViewportHeight: { type: Number },
    maxAgentSteps: { type: Number, min: 50, max: 150 },
    embedding: { type: [Number], default: undefined },
    files: [{
      fileName: { type: String, required: true },
      contentType: { type: String, required: true },
      uploadedAt: { type: Date, default: Date.now },
    }],
    browserUseSessionId: { type: String },
  },
  { timestamps: true }
);

TestSchema.virtual('persona', {
  ref: 'Persona',
  localField: 'personas',
  foreignField: '_id',
  justOne: true,
});

// Ensure virtuals are included when converting to JSON / Object
TestSchema.set('toObject', { virtuals: true });
TestSchema.set('toJSON', { virtuals: true });

export default mongoose.model<ITest>("Test", TestSchema); 