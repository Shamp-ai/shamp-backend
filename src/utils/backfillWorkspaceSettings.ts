import { connectDB } from "../lib/mongo";
import User from "../models/user.model";
import WorkspaceSettings from "../models/workspaceSettings.model";

/**
 * Ensures every root admin (admin with no invitedBy) has a WorkspaceSettings document.
 * Inserts one with default values (maxAgentStepsDefault = 50) when missing.
 * Returns the number of documents inserted.
 */
export async function backfillWorkspaceSettings(): Promise<number> {
  await connectDB();
  const rootAdmins = await User.find({
    role: "admin",
    $or: [{ invitedBy: null }, { invitedBy: { $exists: false } }],
  });

  let inserted = 0;
  for (const admin of rootAdmins) {
    const exists = await WorkspaceSettings.findOne({ adminId: admin._id });
    if (!exists) {
      await WorkspaceSettings.create({ adminId: admin._id });
      inserted++;
    }
  }
  return inserted;
}

// If this file is executed directly with ts-node, run the backfill immediately.
if (require.main === module) {
  backfillWorkspaceSettings()
    .then((cnt) => {
      console.log(`Backfill complete – created ${cnt} WorkspaceSettings docs.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Backfill failed:", err);
      process.exit(1);
    });
} 