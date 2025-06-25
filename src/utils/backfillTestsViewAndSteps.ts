import { connectDB } from "../lib/mongo";
import Test from "../models/test.model";
import User from "../models/user.model";
import WorkspaceSettings from "../models/workspaceSettings.model";

/**
 * Backfills browserViewportWidth, browserViewportHeight, and maxAgentSteps
 * for existing Test documents where they are missing.
 *
 *  - viewport width defaults to 1280
 *  - viewport height defaults to 960
 *  - maxAgentSteps defaults to the workspace's maxAgentStepsDefault (or 50)
 *
 * Returns { updated: number }
 */
export async function backfillTestsViewAndSteps(): Promise<{ updated: number }> {
  await connectDB();

  const tests = await Test.find({
    $or: [
      { browserViewportWidth: { $exists: false } },
      { browserViewportHeight: { $exists: false } },
      { maxAgentSteps: { $exists: false } },
    ],
  });

  let updated = 0;

  for (const test of tests) {
    let needsSave = false;

    if (test.browserViewportWidth === undefined) {
      (test as any).browserViewportWidth = 1280;
      needsSave = true;
    }
    if (test.browserViewportHeight === undefined) {
      (test as any).browserViewportHeight = 960;
      needsSave = true;
    }
    if ((test as any).maxAgentSteps === undefined) {
      // Determine workspace default
      let defaultSteps = 50;
      const creatorId = (test as any).createdBy;
      let rootAdminId = creatorId?.toString() || "";
      try {
        const creatorDoc: any = await User.findById(creatorId).select("invitedBy");
        if (creatorDoc) {
          rootAdminId = creatorDoc.invitedBy ? creatorDoc.invitedBy.toString() : creatorDoc._id.toString();
        }
      } catch {}
      const ws = await WorkspaceSettings.findOne({ adminId: rootAdminId });
      if (ws && ws.maxAgentStepsDefault) defaultSteps = ws.maxAgentStepsDefault;
      (test as any).maxAgentSteps = defaultSteps;
      needsSave = true;
    }

    if (needsSave) {
      await test.save();
      updated++;
    }
  }

  return { updated };
}

// Run directly
if (require.main === module) {
  backfillTestsViewAndSteps()
    .then(({ updated }) => {
      console.log(`Backfill complete – updated ${updated} Test documents.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Backfill failed:", err);
      process.exit(1);
    });
} 