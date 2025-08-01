import mongoose, { Schema, Document } from "mongoose";

export type NotificationType =
  | "testRunStopped"
  | "batchTestCompleted"
  | "scheduleRunUpcoming" 
  | "projectTestsCompleted" 
  | "workspaceTestsCompleted";

export interface INotification extends Document {
  user: mongoose.Types.ObjectId;            // Recipient user
  type: NotificationType;                   // Kind of notification
  data?: Record<string, unknown>;           // Arbitrary payload (e.g. ids, message)
  read: boolean;                            // Whether recipient has opened/dismissed
  workspace?: mongoose.Types.ObjectId;      // Workspace related to notification (optional for legacy)
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema: Schema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: {
      type: String,
      enum: ["testRunStopped", "batchTestCompleted", "scheduleRunUpcoming", "projectTestsCompleted", "workspaceTestsCompleted"],
      required: true,
    },
    data: { type: Schema.Types.Mixed },
    read: { type: Boolean, default: false },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  },
  { timestamps: true }
);

export default mongoose.model<INotification>("Notification", NotificationSchema); 