import mongoose from "mongoose";

export async function createTestRunStoppedNotification(testRunId: string) {
  const Notification = (await import("../models/notification.model")).default;
  const TestRun = (await import("../models/testrun.model")).default;

  const run = await TestRun.findById(testRunId)
    .populate({ path: "test", select: "name" })
    .populate({ path: "persona", select: "name avatarUrl" })
    .lean();
  if (!run) return;

  // Resolve fields
  const testName = run.test && typeof run.test === "object" && "name" in run.test ? (run.test as any).name : undefined;
  const personaName = run.persona && typeof run.persona === "object" && "name" in run.persona ? (run.persona as any).name : undefined;
  const personaAvatarUrl = run.persona && typeof run.persona === "object" && "avatarUrl" in run.persona ? (run.persona as any).avatarUrl : undefined;

  // Determine recipient (creator/admin)
  const recipient: mongoose.Types.ObjectId = run.createdBy as any;

  await Notification.create({
    user: recipient,
    type: "testRunStopped",
    data: {
      testRunId: run._id,
      testName,
      personaName,
      personaAvatarUrl,
      status: run.status,
      browserUseStatus: run.browserUseStatus,
    },
  });
} 