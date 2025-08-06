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

  const created = await Notification.create({
    user: recipient,
    type: "testRunStopped",
    workspace: run.workspace,
    data: {
      testRunId: run._id,
      testName,
      personaName,
      personaAvatarUrl,
      status: run.status,
      browserUseStatus: run.browserUseStatus,
    },
  });

  // Emit real-time event
  const ioGlobal = (global as any).io || null;
  if (ioGlobal) {
    ioGlobal.emit('notification:created', created);
  }
}

export async function createBatchTestCompletedNotification(batchTestId: string) {
  const Notification = (await import("../models/notification.model")).default;
  const BatchTest = (await import("../models/batchTest.model")).default;

  const batch = await BatchTest.findById(batchTestId)
    .populate({ path: "test", select: "name" })
    .populate({ path: "batchPersona", select: "name" })
    .lean();
  if (!batch) return;

  const testName = batch.test && typeof batch.test === "object" && "name" in batch.test ? (batch.test as any).name : undefined;
  const batchPersonaName = batch.batchPersona && typeof batch.batchPersona === "object" && "name" in batch.batchPersona ? (batch.batchPersona as any).name : undefined;

  const recipient = batch.createdBy as mongoose.Types.ObjectId;

  const created = await Notification.create({
    user: recipient,
    type: "batchTestCompleted",
    workspace: batch.workspace,
    data: {
      batchTestId: batch._id,
      testName,
      batchPersonaName,
      status: batch.status,
    },
  });

  const ioGlobal = (global as any).io || null;
  if (ioGlobal) {
    ioGlobal.emit('notification:created', created);
  }
}

export async function createProjectTestsCompletedNotification(projectId: string, testsCount: number) {
  const Notification = (await import("../models/notification.model")).default;
  const Project = (await import("../models/project.model")).default;

  const proj = await Project.findById(projectId).lean();
  if (!proj) return;

  const recipient = proj.createdBy as mongoose.Types.ObjectId;

  const created = await Notification.create({
    user: recipient,
    type: "projectTestsCompleted",
    workspace: proj.workspace,
    data: {
      projectId: proj._id,
      projectName: proj.name,
      testsCount,
    },
  });

  const ioGlobal = (global as any).io || null;
  if (ioGlobal) ioGlobal.emit('notification:created', created);
}

export async function createWorkspaceTestsCompletedNotification(workspaceId: string, testsCount: number) {
  const Notification = (await import("../models/notification.model")).default;
  const Workspace = (await import("../models/workspace.model")).default;
  const ws = await Workspace.findById(workspaceId).lean();
  if (!ws) return;
  const recipient = ws.ownerId as mongoose.Types.ObjectId;
  const created = await Notification.create({
    user: recipient,
    type: "workspaceTestsCompleted",
    workspace: ws._id,
    data: {
      workspaceId: ws._id,
      workspaceName: ws.name,
      testsCount,
    },
  });
  const ioGlobal = (global as any).io || null;
  if (ioGlobal) ioGlobal.emit('notification:created', created);
}

export async function createScheduleRunUpcomingNotification(scheduleId: string, runTime: Date) {
  const Notification = (await import("../models/notification.model")).default;
  const TestSchedule = (await import("../models/testSchedule.model")).default;

  const sched = await TestSchedule.findById(scheduleId)
    .populate({ path: "test", select: "name" })
    .populate({ path: "persona", select: "name avatarUrl" })
    .lean();
  if (!sched) return;

  // Abort if notification already sent for this schedule instance
  if ((sched as any).upcomingNotified) return;

  const testName = sched.test && typeof sched.test === "object" && "name" in sched.test ? (sched.test as any).name : undefined;
  const personaName = sched.persona && typeof sched.persona === "object" && "name" in sched.persona ? (sched.persona as any).name : undefined;
  const personaAvatarUrl = sched.persona && typeof sched.persona === "object" && "avatarUrl" in sched.persona ? (sched.persona as any).avatarUrl : undefined;

  const recipient = sched.createdBy as mongoose.Types.ObjectId;

  const created = await Notification.create({
    user: recipient,
    type: "scheduleRunUpcoming",
    workspace: sched.workspace,
    data: {
      scheduleId: sched._id,
      runTime,
      testName,
      personaName,
      personaAvatarUrl,
    },
  });

  const ioGlobal = (global as any).io || null;
  if (ioGlobal) {
    ioGlobal.emit('notification:created', created);
  }

  // Mark schedule as notified to prevent duplicates
  try {
    const TestSchedule = (await import("../models/testSchedule.model")).default;
    await TestSchedule.updateOne({ _id: sched._id }, { $set: { upcomingNotified: true } });
  } catch {/* ignore */}
} 