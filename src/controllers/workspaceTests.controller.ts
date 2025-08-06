import { Request, Response } from "express";
import Workspace from "../models/workspace.model";
import Test from "../models/test.model";
import { checkPermission } from "../services/autumn.service";
import { runBrowserUseTestRunCore } from "./testrun.controller";
import { pauseBrowserUseTask, resumeBrowserUseTask, stopBrowserUseTask, deleteBrowserProfile } from "../services/browseruse.service";
import { handleUnexpectedError } from "../utils/errors";

// Emit utility
function emitWorkspaceStatus(io: any, workspaceId: string, status: "idle" | "running" | "paused" | "done") {
  if (io) io.emit("workspace:testsStatusUpdated", { workspace: workspaceId, testsRunStatus: status });
}

export const runWorkspaceTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });

    const { testIds } = (req.body || {}) as { testIds?: string[] };
    const workspaceId = req.workspaceId;

    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) return res.status(404).json({ error: "Workspace not found" });

    // Prevent overlap
    if (["running", "paused"].includes(workspace.testsRunStatus || "")) {
      return res.status(409).json({ error: "A workspace-level test suite is already in progress" });
    }

    // Feature checks
    try {
      const permParallel = await checkPermission(workspaceId, { featureId: "parallel_runs" });
      if (!permParallel.allowed) return res.status(402).json({ error: "Parallel runs not available", code: permParallel.code });
    } catch {
      return res.status(500).json({ error: "Billing check failed" });
    }

    // Credit check – flat 20
    try {
      const permCredits = await checkPermission(workspaceId, { featureId: "credits", requiredBalance: 20 });
      if (!permCredits.allowed) return res.status(402).json({ error: "Insufficient credits", code: permCredits.code, balance: permCredits.balance });
    } catch {
      return res.status(500).json({ error: "Billing check failed" });
    }

    // Determine tests
    let query: any = { workspace: workspaceId, trashed: { $ne: true } };
    if (Array.isArray(testIds) && testIds.length) {
      const mongoose = (await import("mongoose")).default;
      query._id = { $in: testIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) };
    }
    let tests = await Test.find(query);
    if (!tests.length) return res.status(400).json({ error: "No tests available in workspace" });

    // Mark running
    workspace.testsRunStatus = "running";
    await workspace.save();
    const io = req.app.get("io");
    emitWorkspaceStatus(io, workspaceId, "running");

    // Fan-out
    const runPromises = tests.map(async (t: any) => {
      const persona = Array.isArray(t.personas) && t.personas.length ? t.personas[0] : (t as any).persona;
      if (!persona) return null;
      try {
        return await runBrowserUseTestRunCore({
          testId: t._id.toString(),
          userId: req.user._id.toString(),
          personaId: String(persona),
          io,
          browserViewportWidth: (t as any).browserViewportWidth,
          browserViewportHeight: (t as any).browserViewportHeight,
          maxAgentSteps: (t as any).maxAgentSteps,
        });
      } catch {
        return null;
      }
    });

    const runs = (await Promise.all(runPromises)).filter(Boolean) as any[];
    if (!runs.length) return res.status(500).json({ error: "Failed to start any test runs" });

    // Watcher to mark done & notifications
    (async () => {
      try {
        const TestRunModel = (await import("../models/testrun.model")).default;
        const runIds = runs.map((r) => r._id.toString());
        let done = false;
        while (!done) {
          const remaining = await TestRunModel.countDocuments({ _id: { $in: runIds }, status: { $in: ["running", "paused", "pending"] } });
          if (!remaining) {
            // Safety net: ensure browser profiles are deleted
            try {
              const runsDocs = await TestRunModel.find({ _id: { $in: runIds } });
              for (const r of runsDocs) {
                if ((r as any).browserUseProfileId) {
                  try { await deleteBrowserProfile((r as any).browserUseProfileId); } catch {}
                }
              }
            } catch {/* ignore */}

            const fresh = await Workspace.findById(workspaceId);
            if (fresh) {
              fresh.testsRunStatus = "done";
              await fresh.save();
              emitWorkspaceStatus((global as any).io || io, workspaceId, "done");

              // Notification
              // try {
              //   const { sendTemplatedEmail } = await import("../services/emailTemplate.service");
              //   const { createWorkspaceTestsCompletedNotification } = await import("../utils/notifications");
              //   // send email to workspace owner
              //   const User = (await import("../models/user.model")).default;
              //   const owner = await User.findById(fresh.ownerId);
              //   if (owner?.email) {
              //     const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || process.env.FRONTEND_URL || "http://localhost:3000";
              //     const link = `${FRONTEND_BASE_URL}`; // could point to tests tab list
              //     await sendTemplatedEmail({
              //       to: owner.email,
              //       subject: "Workspace tests completed",
              //       template: "workspace-tests-finished", // reuse template; projectName -> fresh.name
              //       data: { firstName: owner.firstName ?? "there", workspaceName: fresh.name, testsCount: tests.length, workspaceLink: link },
              //     });
              //   }
              //   await createWorkspaceTestsCompletedNotification(workspaceId, tests.length);
              // } catch {/* ignore */}
            }
            done = true;
          } else {
            await new Promise((r) => setTimeout(r, 15000));
          }
        }
      } catch {/* ignore */ }
    })();

    res.status(201).json({ runs: runs.map((r) => r._id) });
  } catch (err) { handleUnexpectedError(res, err, "Failed to start workspace test runs"); }
};

// Pause, resume, stop functions would mirror project-level ones but scoped to workspace testsRunStatus and selecting tests by workspace.
// For brevity, implement stop only to reset status:
export const pauseWorkspaceTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const workspaceId = req.workspaceId;
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) return res.status(404).json({ error: "Workspace not found" });
    if (workspace.testsRunStatus !== "running") return res.status(400).json({ error: "Workspace tests are not running" });

    const TestRunModel = (await import("../models/testrun.model")).default;
    const runs = await TestRunModel.find({ workspace: workspaceId, status: "running" });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await pauseBrowserUseTask(run.browserUseTaskId); } catch {}
        run.status = "paused";
        run.browserUseStatus = "paused";
        await run.save();
      }
    }
    workspace.testsRunStatus = "paused";
    await workspace.save();
    emitWorkspaceStatus(io, workspaceId, "paused");
    res.json({ message: "Workspace test runs paused" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to pause workspace tests"); }
};

export const resumeWorkspaceTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const workspaceId = req.workspaceId;
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) return res.status(404).json({ error: "Workspace not found" });
    if (workspace.testsRunStatus !== "paused") return res.status(400).json({ error: "Workspace tests are not paused" });

    const TestRunModel = (await import("../models/testrun.model")).default;
    const runs = await TestRunModel.find({ workspace: workspaceId, status: "paused" });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await resumeBrowserUseTask(run.browserUseTaskId); } catch {}
        run.status = "running";
        run.browserUseStatus = "running";
        await run.save();
      }
    }
    workspace.testsRunStatus = "running";
    await workspace.save();
    emitWorkspaceStatus(io, workspaceId, "running");
    res.json({ message: "Workspace test runs resumed" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to resume workspace tests"); }
};

export const stopWorkspaceTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const workspaceId = req.workspaceId;
    const WorkspaceModel = Workspace;
    const workspace = await WorkspaceModel.findById(workspaceId);
    if (!workspace) return res.status(404).json({ error: "Workspace not found" });
    if (!["running", "paused"].includes(workspace.testsRunStatus || "")) return res.status(400).json({ error: "No active suite" });

    const TestRunModel = (await import("../models/testrun.model")).default;
    const runs = await TestRunModel.find({ workspace: workspaceId, status: { $in: ["running", "paused"] } });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await stopBrowserUseTask(run.browserUseTaskId); } catch {}

        if ((run as any).browserUseProfileId) {
          try { await deleteBrowserProfile((run as any).browserUseProfileId); } catch {}
        }

        run.status = "cancelled";
        await run.save();
      }
    }
    workspace.testsRunStatus = "done";
    await workspace.save();
    emitWorkspaceStatus(io, workspaceId, "done");
    res.json({ message: "Workspace test runs stopped" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to stop workspace tests"); }
};