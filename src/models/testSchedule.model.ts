import mongoose, { Schema, Document } from "mongoose";

export interface ITestSchedule extends Document {
  test: mongoose.Types.ObjectId;
  persona: mongoose.Types.ObjectId;
  recurrenceRule: string; // cron string
  nextRun: Date;
  // The original date/time the user selected when creating the recurring schedule
  anchorDate?: Date;
  active: boolean;
  upcomingNotified: boolean;
  workspace?: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  trashed?: boolean;
}

const TestScheduleSchema = new Schema({
  test: { type: Schema.Types.ObjectId, ref: "Test", required: true },
  persona: { type: Schema.Types.ObjectId, ref: "Persona", required: true },
  recurrenceRule: { type: String, required: true },
  nextRun: { type: Date, required: true },
  anchorDate: { type: Date },
  active: { type: Boolean, default: true },
  upcomingNotified: { type: Boolean, default: false },
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  trashed: { type: Boolean, default: false },
}, { timestamps: true });

export default mongoose.model<ITestSchedule>("TestSchedule", TestScheduleSchema); 