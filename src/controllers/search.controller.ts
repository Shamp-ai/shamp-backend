import { Request, Response } from "express";
import Test from "../models/test.model";
import User from "../models/user.model";
import TestRun from "../models/testrun.model";
import { generateEmbedding } from "../services/embedding.service";

// Name of the MongoDB Atlas vector search index to use. Keep it configurable via env but fallback to a sensible default.
const TEST_VECTOR_INDEX = process.env.TEST_VECTOR_INDEX || "tests_vector_index";

// Maximum number of search results to return if the client does not specify a limit.
const DEFAULT_LIMIT = 20;

/**
 * GET /api/search?q=...&limit=20
 *
 * Performs a vector similarity search against the Tests collection using the
 * query string provided by the caller. Results are automatically filtered so
 * that the caller only receives tests that belong to their admin-group.
 *
 * Lightweight objects are returned so the UI can present search suggestions
 * without having to make additional API calls.
 */
export const searchTests = async (req: Request, res: Response) => {
  try {
    // ----- Auth check -----
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const qRaw = String(req.query.q || "").trim();
    if (!qRaw) {
      return res.status(400).json({ error: "Missing ?q query parameter" });
    }

    const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || DEFAULT_LIMIT), 10)));

    // ----- Build query embedding -----
    const queryEmbedding = await generateEmbedding(qRaw);

    // ----- Vector search aggregation -----
    const vectorHits: Array<any> = await (Test as any).aggregate([
      {
        $vectorSearch: {
          index: TEST_VECTOR_INDEX,
          path: "embedding",
          queryVector: queryEmbedding,
          numCandidates: 200,
          limit,
        },
      } as any,
      {
        $project: {
          _id: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ]).exec();

    if (!vectorHits.length) return res.json([]);

    // Store score mapping to preserve ranking later
    const scoreMap = new Map<string, number>();
    vectorHits.forEach((h: any, idx: number) => {
      const sc = typeof h.score === "number" ? h.score : vectorHits.length - idx;
      scoreMap.set(String(h._id), sc);
    });

    const hitIds = vectorHits.map((h: any) => h._id);
    const tests = await Test.find({ _id: { $in: hitIds }, trashed: { $ne: true } })
      .populate("project", "name")
      .populate("personas", "name")
      .populate("persona", "name")
      .populate("createdBy")
      .lean();

    // Determine admin group for the requesting user
    const requester = await User.findById(req.user._id).select("invitedBy").lean();
    if (!requester) {
      return res.status(401).json({ error: "User not found" });
    }
    const requesterAdminId = requester.invitedBy ? String(requester.invitedBy) : String(req.user._id);

    // Access-control filtering: include only tests that belong to the same admin group
    const accessibleTests = tests.filter((t: any) => {
      const creator: any = t.createdBy;
      if (!creator) return false; // orphaned tests – skip
      const owningAdminId = creator.invitedBy ? String(creator.invitedBy) : String(creator._id);
      return owningAdminId === requesterAdminId;
    });

    // Build detailed response objects mirroring getTests
    const detailed = await Promise.all(
      accessibleTests.map(async (testDoc: any) => {
        const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
          TestRun.countDocuments({ test: testDoc._id, status: "succeeded" }),
          TestRun.countDocuments({ test: testDoc._id, status: "failed" }),
          TestRun.countDocuments({ test: testDoc._id }),
        ]);

        const creator = testDoc.createdBy as any;
        const creatorSafe = creator
          ? {
              name: `${creator.firstName ?? ""} ${creator.lastName ?? ""}`.trim(),
              role: creator.role,
            }
          : null;

        return {
          _id: testDoc._id,
          name: testDoc.name,
          description: testDoc.description,
          project: testDoc.project
            ? { _id: (testDoc.project as any)._id, name: (testDoc.project as any).name }
            : null,
          persona: (() => {
            if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
              const p: any = testDoc.personas[0];
              return p ? { _id: p._id, name: p.name } : null;
            }
            if (testDoc.persona) {
              return { _id: (testDoc.persona as any)._id, name: (testDoc.persona as any).name };
            }
            return null;
          })(),
          personas: (() => {
            if (Array.isArray(testDoc.personas)) {
              return (testDoc.personas as any[])
                .map((p) => p && { _id: p._id, name: p.name })
                .filter(Boolean);
            }
            return [];
          })(),
          personaNames: (() => {
            if (Array.isArray(testDoc.personas)) {
              return (testDoc.personas as any[])
                .map((p) => p && p.name)
                .filter(Boolean);
            }
            return [];
          })(),
          successfulRuns,
          failedRuns,
          totalRuns,
          analysis: testDoc.analysis,
          browserViewportWidth: testDoc.browserViewportWidth,
          browserViewportHeight: testDoc.browserViewportHeight,
          createdBy: creatorSafe,
          createdAt: testDoc.createdAt,
          updatedAt: testDoc.updatedAt,
          score: scoreMap.get(String(testDoc._id)) ?? null, // for sorting, removed later
        } as any;
      })
    );

    // sort by score descending then slice limit
    const finalResp = detailed
      .sort((a: any, b: any) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, limit)
      .map(({ score, ...rest }) => rest); // exclude score field

    res.json(finalResp);
  } catch (err) {
    console.error("searchTests error", err);
    res.status(500).json({ error: (err as Error).message });
  }
};

/**
 * GET /api/search/names?q=...
 *
 * Performs simple case-insensitive name matching (Regex) across Tests,
 * Projects, Personas and BatchPersonas. Each list is filtered so that the
 * caller only receives documents that belong to their admin group. Returns
 * lightweight arrays – just `_id` and `name` – for each collection.
 */
export const searchNames = async (req: Request, res: Response) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ error: "Not authenticated" });
    }

    const q = String(req.query.q || "").trim();
    if (!q) return res.status(400).json({ error: "Missing ?q query parameter" });

    const limit = Math.max(1, Math.min(50, parseInt(String(req.query.limit || 10), 10)));

    // Determine admin group id for the requester
    const requester = await User.findById(req.user._id).select("invitedBy");
    if (!requester) return res.status(401).json({ error: "User not found" });
    const adminId = requester.invitedBy ? requester.invitedBy.toString() : requester._id.toString();

    const regex = new RegExp(q, "i");

    // Helper function to filter by admin group
    const belongsToAdmin = (creator: any): boolean => {
      if (!creator) return false;
      const owningAdminId = creator.invitedBy ? creator.invitedBy.toString() : creator._id.toString();
      return owningAdminId === adminId;
    };

    // --- Tests ---
    const testsRaw = await Test.find({ name: regex, trashed: { $ne: true } })
      .select("_id name createdBy")
      .populate({ path: "createdBy", select: "invitedBy" })
      .limit(limit * 2) // fetch extra for filtering
      .lean();
    const tests = testsRaw
      .filter((t: any) => belongsToAdmin(t.createdBy))
      .slice(0, limit)
      .map((t: any) => ({ _id: t._id, name: t.name }));

    // --- Projects ---
    const Project = (await import("../models/project.model")).default;
    const projectsRaw = await Project.find({ name: regex, trashed: { $ne: true } })
      .select("_id name createdBy invitedBy")
      .populate({ path: "createdBy", select: "invitedBy" })
      .limit(limit * 2)
      .lean();
    const projects = projectsRaw
      .filter((p: any) => belongsToAdmin(p.createdBy))
      .slice(0, limit)
      .map((p: any) => ({ _id: p._id, name: p.name }));

    // --- Personas ---
    const Persona = (await import("../models/persona.model")).default;
    const personasRaw = await Persona.find({ name: regex })
      .select("_id name createdBy")
      .populate({ path: "createdBy", select: "invitedBy" })
      .limit(limit * 2)
      .lean();
    const personas = personasRaw
      .filter((p: any) => belongsToAdmin(p.createdBy))
      .slice(0, limit)
      .map((p: any) => ({ _id: p._id, name: p.name }));

    // --- BatchPersonas ---
    const BatchPersona = (await import("../models/batchPersona.model")).default;
    const batchRaw = await BatchPersona.find({ name: regex })
      .select("_id name createdBy")
      .populate({ path: "createdBy", select: "invitedBy" })
      .limit(limit * 2)
      .lean();
    const batchpersonas = batchRaw
      .filter((b: any) => belongsToAdmin(b.createdBy))
      .slice(0, limit)
      .map((b: any) => ({ _id: b._id, name: b.name }));

    res.json({ tests, projects, personas, batchpersonas });
  } catch (err) {
    console.error("searchNames error", err);
    res.status(500).json({ error: (err as Error).message });
  }
}; 