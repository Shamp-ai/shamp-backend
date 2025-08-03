import { Request, Response } from "express";
import Project from "../models/project.model";
import Test from "../models/test.model";
import { getUserWorkspaceRole } from "../utils/permissions";
import { checkPermission } from "../services/autumn.service";
import { runBrowserUseTestRunCore } from "./testrun.controller";
import { pauseBrowserUseTask, resumeBrowserUseTask, stopBrowserUseTask, deleteBrowserProfile } from "../services/browseruse.service";
import { handleUnexpectedError } from "../utils/errors";

// Small helper for socket emission
function emitProjectStatus(io: any, projectId: string, status: "idle" | "running" | "paused" | "done", workspaceId: string) {
  if (io) io.emit("project:testsStatusUpdated", { _id: projectId, testsRunStatus: status, workspace: workspaceId });
}

export const runProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) {
      return res.status(401).json({ error: "Not authenticated or workspace context missing" });
    }

    const { projectId } = req.params as { projectId: string };
    const { testIds } = (req.body || {}) as { testIds?: string[] };
    if (!projectId) return res.status(400).json({ error: "projectId parameter missing" });

    const project = await Project.findById(projectId).populate("createdBy");
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (project.workspace?.toString() !== req.workspaceId) return res.status(403).json({ error: "Forbidden" });

    const userRole = await getUserWorkspaceRole(req.user._id, req.workspaceId);
    if (!userRole) return res.status(403).json({ error: "Access denied to this workspace" });

    // Feature flag – parallel runs
    try {
      const permParallel = await checkPermission(req.workspaceId, { featureId: "parallel_runs" });
      if (!permParallel.allowed) return res.status(402).json({ error: "Parallel runs feature not available on current plan", code: permParallel.code });
    } catch (err) {
      return res.status(500).json({ error: "Billing check failed" });
    }

    if (["running", "paused"].includes(project.testsRunStatus || "")) {
      return res.status(409).json({ error: "A test suite is already in progress for this project" });
    }

    // Decide tests
    let query: any = { project: projectId, trashed: { $ne: true } };
    if (Array.isArray(testIds) && testIds.length) {
      const mongoose = (await import("mongoose")).default;
      query._id = { $in: testIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) };
    }
    let tests = await Test.find(query);
    tests = tests.filter((t) => String(t.project) === projectId);
    if (!tests.length) return res.status(400).json({ error: "No tests available for this project" });

    // Credit check – flat 20
    try {
      const permCredits = await checkPermission(req.workspaceId, { featureId: "credits", requiredBalance: 20 });
      if (!permCredits.allowed) return res.status(402).json({ error: "Insufficient credits", code: permCredits.code, balance: permCredits.balance });
    } catch {
      return res.status(500).json({ error: "Billing check failed" });
    }

    // Mark running
    project.testsRunStatus = "running";
    await project.save();
    const io = req.app.get("io");
    emitProjectStatus(io, String(project._id), "running", req.workspaceId);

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


    // Watcher to flip status to done
    (async () => {
      try {
        const TestRunModel = (await import("../models/testrun.model")).default;
        const runIds = runs.map((r) => r._id.toString());
        let done = false;
        while (!done) {
          const remaining = await TestRunModel.countDocuments({ _id: { $in: runIds }, status: { $in: ["running", "paused", "pending"] } });
          if (!remaining) {
            // Ensure any dedicated browser profiles are deleted after all runs finish
            try {
              const runsDocs = await TestRunModel.find({ _id: { $in: runIds } });
              for (const r of runsDocs) {
                if ((r as any).browserUseProfileId) {
                  try { await deleteBrowserProfile((r as any).browserUseProfileId); } catch {}
                }
              }
            } catch {/* ignore */}

            const fresh = await Project.findById(projectId);
            if (fresh) {
              fresh.testsRunStatus = "done";
              await fresh.save();

              /* Email & notification disabled
            // Email notification that suite completed
              try {
                const { sendTemplatedEmail } = await import("../services/emailTemplate.service");
                const userEmail = (req.user as any).email;
                if (userEmail) {
                  const firstName = ((req.user as any).firstName || "").trim() || "there";
                  const projectName = fresh.name;
                  const testsCount = tests.length;
                  const FRONTEND_BASE_URL = process.env.FRONTEND_BASE_URL || process.env.FRONTEND_URL || "http://localhost:3000";
                  const projectLink = `${FRONTEND_BASE_URL}/home/${projectId}?tab=tests`;
                  await sendTemplatedEmail({
                    to: userEmail,
                    subject: `Your project tests have completed`,
                    template: "project-tests-finished",
                    data: { firstName, projectName, testsCount, projectLink },
                  });

                  try {
                    const { createProjectTestsCompletedNotification } = await import("../utils/notifications");
                    await createProjectTestsCompletedNotification(projectId, testsCount);
                  } catch (notifErr) {
                    console.error("Failed to create projectTestsCompleted notification:", notifErr);
                  }
                }
              } catch (emailErr) {
                console.error("Failed to send project tests finished email:", emailErr);
              }
              */
              emitProjectStatus((global as any).io || io, String(fresh._id), "done", String(req.workspaceId));
            }
            done = true;
          } else {
            await new Promise((r) => setTimeout(r, 15000));
          }
        }
      } catch {/* ignore */}
    })();

    res.status(201).json({ runs: runs.map((r) => r._id) });
  } catch (err) {
    handleUnexpectedError(res, err, "Failed to start project test runs");
  }
};

// Pause
export const pauseProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const { id } = req.params as { id: string };
    const project = await Project.findById(id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (project.workspace?.toString() !== req.workspaceId) return res.status(403).json({ error: "Forbidden" });
    if (project.testsRunStatus !== "running") return res.status(400).json({ error: "Project tests are not running" });

    // fetch runs
    const TestRunModel = (await import("../models/testrun.model")).default;
    const testIds = (await Test.find({ project: id }).select("_id")).map((t) => t._id);
    const runs = await TestRunModel.find({ test: { $in: testIds }, status: "running" });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await pauseBrowserUseTask(run.browserUseTaskId); } catch {}
        run.status = "paused";
        await run.save();
        if (io) io.emit("testRun:paused", { testRunId: run._id, workspace: req.workspaceId });
      }
    }
    project.testsRunStatus = "paused";
    await project.save();
    emitProjectStatus(io, id, "paused", req.workspaceId);
    res.json({ message: "Project test runs paused" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to pause project tests"); }
};

// Resume
export const resumeProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const { id } = req.params as { id: string };
    const project = await Project.findById(id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (project.workspace?.toString() !== req.workspaceId) return res.status(403).json({ error: "Forbidden" });
    if (project.testsRunStatus !== "paused") return res.status(400).json({ error: "Project tests are not paused" });

    const TestRunModel = (await import("../models/testrun.model")).default;
    const testIds = (await Test.find({ project: id }).select("_id")).map((t) => t._id);
    const runs = await TestRunModel.find({ test: { $in: testIds }, status: "paused" });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await resumeBrowserUseTask(run.browserUseTaskId); } catch {}
        run.status = "running";
        await run.save();
        if (io) io.emit("testRun:resumed", { testRunId: run._id, workspace: req.workspaceId });
      }
    }
    project.testsRunStatus = "running";
    await project.save();
    emitProjectStatus(io, id, "running", req.workspaceId);
    res.json({ message: "Project test runs resumed" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to resume project tests"); }
};

// Stop
export const stopProjectTests = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.workspaceId) return res.status(401).json({ error: "Not authenticated" });
    const { id } = req.params as { id: string };
    const project = await Project.findById(id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    if (project.workspace?.toString() !== req.workspaceId) return res.status(403).json({ error: "Forbidden" });
    if (!["running", "paused"].includes(project.testsRunStatus || "")) return res.status(400).json({ error: "Project tests are not active" });

    const TestRunModel = (await import("../models/testrun.model")).default;
    const testIds = (await Test.find({ project: id }).select("_id")).map((t) => t._id);
    const runs = await TestRunModel.find({ test: { $in: testIds }, status: { $in: ["running", "paused"] } });
    const io = req.app.get("io");
    for (const run of runs) {
      if (run.browserUseTaskId) {
        try { await stopBrowserUseTask(run.browserUseTaskId); } catch {}

        // Attempt to delete the dedicated browser profile, mirroring cleanupBrowserUseTask logic
        if ((run as any).browserUseProfileId) {
          try { await deleteBrowserProfile((run as any).browserUseProfileId); } catch {}
        }

        run.status = "cancelled";
        run.finishedAt = new Date();
        await run.save();
        if (io) io.emit("testRun:stopped", { testRunId: run._id, workspace: req.workspaceId });
      }
    }
    project.testsRunStatus = "done";
    await project.save();
    emitProjectStatus(io, id, "done", req.workspaceId);
    res.json({ message: "Project test runs stopped" });
  } catch (err) { handleUnexpectedError(res, err, "Failed to stop project tests"); }
};
