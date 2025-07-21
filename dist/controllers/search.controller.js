"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.searchNames = exports.searchTests = void 0;
const test_model_1 = __importDefault(require("../models/test.model"));
const testrun_model_1 = __importDefault(require("../models/testrun.model"));
const embedding_service_1 = require("../services/embedding.service");
const permissions_1 = require("../utils/permissions");
const errors_1 = require("../utils/errors");
// Name of the MongoDB Atlas vector search index to use. Keep it configurable via env but fallback to a sensible default.
const TEST_VECTOR_INDEX = process.env.TEST_VECTOR_INDEX;
// Maximum number of search results to return if the client does not specify a limit.
const DEFAULT_LIMIT = 20;
/**
 * GET /api/search?q=...&limit=20
 *
 * Performs a vector similarity search against the Tests collection using the
 * query string provided by the caller. Results are automatically filtered so
 * that the caller only receives tests that belong to their workspace.
 *
 * Lightweight objects are returned so the UI can present search suggestions
 * without having to make additional API calls.
 */
const searchTests = async (req, res) => {
    try {
        // ----- Auth check -----
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const qRaw = String(req.query.q || "").trim();
        if (!qRaw) {
            return res.status(400).json({ error: "Missing ?q query parameter" });
        }
        const limit = Math.max(1, Math.min(100, parseInt(String(req.query.limit || DEFAULT_LIMIT), 10)));
        // ----- Build query embedding -----
        const queryEmbedding = await (0, embedding_service_1.generateEmbedding)(qRaw);
        // ----- Vector search aggregation -----
        const vectorHits = await test_model_1.default.aggregate([
            {
                $vectorSearch: {
                    index: TEST_VECTOR_INDEX,
                    path: "embedding",
                    queryVector: queryEmbedding,
                    numCandidates: 200,
                    limit,
                },
            },
            {
                $project: {
                    _id: 1,
                    score: { $meta: "vectorSearchScore" },
                },
            },
        ]).exec();
        if (!vectorHits.length)
            return res.json([]);
        // Store score mapping to preserve ranking later
        const scoreMap = new Map();
        vectorHits.forEach((h, idx) => {
            const sc = typeof h.score === "number" ? h.score : vectorHits.length - idx;
            scoreMap.set(String(h._id), sc);
        });
        const hitIds = vectorHits.map((h) => h._id);
        const tests = await test_model_1.default.find({ _id: { $in: hitIds }, trashed: { $ne: true } })
            .populate("project", "name")
            .populate("personas", "name")
            .populate("persona", "name")
            .populate("createdBy")
            .lean();
        // Access-control filtering: include only tests that belong to the workspace
        const accessibleTests = [];
        for (const test of tests) {
            if (test.workspace) {
                if (String(test.workspace) !== req.workspaceId)
                    continue; // mismatch, skip
                accessibleTests.push(test);
                continue;
            }
            const creator = test.createdBy;
            if (!creator)
                continue;
            if (await (0, permissions_1.checkWorkspaceAccess)(creator._id.toString(), req.workspaceId)) {
                accessibleTests.push(test);
            }
        }
        // Build detailed response objects mirroring getTests
        const detailed = await Promise.all(accessibleTests.map(async (testDoc) => {
            const [successfulRuns, failedRuns, totalRuns] = await Promise.all([
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: "succeeded" }),
                testrun_model_1.default.countDocuments({ test: testDoc._id, status: "failed" }),
                testrun_model_1.default.countDocuments({ test: testDoc._id }),
            ]);
            const creator = testDoc.createdBy;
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
                    ? { _id: testDoc.project._id, name: testDoc.project.name }
                    : null,
                persona: (() => {
                    if (Array.isArray(testDoc.personas) && testDoc.personas.length > 0) {
                        const p = testDoc.personas[0];
                        return p ? { _id: p._id, name: p.name } : null;
                    }
                    if (testDoc.persona) {
                        return { _id: testDoc.persona._id, name: testDoc.persona.name };
                    }
                    return null;
                })(),
                personas: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas
                            .map((p) => p && { _id: p._id, name: p.name })
                            .filter(Boolean);
                    }
                    return [];
                })(),
                personaNames: (() => {
                    if (Array.isArray(testDoc.personas)) {
                        return testDoc.personas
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
            };
        }));
        // sort by score descending then slice limit
        const finalResp = detailed
            .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
            .slice(0, limit)
            .map(({ score, ...rest }) => rest); // exclude score field
        res.json(finalResp);
    }
    catch (err) {
        console.error("searchTests error", err);
        (0, errors_1.handleUnexpectedError)(res, err, 'Search failed');
    }
};
exports.searchTests = searchTests;
/**
 * GET /api/search/names?q=...
 *
 * Performs simple case-insensitive name matching (Regex) across Tests,
 * Projects, Personas and BatchPersonas. Each list is filtered so that the
 * caller only receives documents that belong to their workspace. Returns
 * lightweight arrays – just `_id` and `name` – for each collection.
 */
const searchNames = async (req, res) => {
    try {
        if (!req.user || !req.workspaceId) {
            return res.status(401).json({ error: "Not authenticated or workspace context missing" });
        }
        const q = String(req.query.q || "").trim();
        if (!q)
            return res.status(400).json({ error: "Missing ?q query parameter" });
        const limit = Math.max(1, Math.min(50, parseInt(String(req.query.limit || 10), 10)));
        const workspaceId = req.workspaceId; // Extract for type safety
        const regex = new RegExp(q, "i");
        // Helper function to filter by workspace access
        const belongsToWorkspace = async (docCreator, docWorkspace) => {
            if (docWorkspace) {
                return String(docWorkspace) === workspaceId;
            }
            if (!docCreator)
                return false;
            return await (0, permissions_1.checkWorkspaceAccess)(docCreator._id.toString(), workspaceId);
        };
        // --- Tests ---
        const testsRaw = await test_model_1.default.find({ name: regex, trashed: { $ne: true } })
            .select("_id name createdBy workspace")
            .populate({ path: "createdBy", select: "_id" })
            .limit(limit * 2) // fetch extra for filtering
            .lean();
        const tests = [];
        for (const test of testsRaw) {
            if (await belongsToWorkspace(test.createdBy, test.workspace)) {
                tests.push({ _id: test._id, name: test.name });
                if (tests.length >= limit)
                    break;
            }
        }
        // --- Projects ---
        const Project = (await Promise.resolve().then(() => __importStar(require("../models/project.model")))).default;
        const projectsRaw = await Project.find({ name: regex, trashed: { $ne: true } })
            .select("_id name createdBy workspace")
            .populate({ path: "createdBy", select: "_id" })
            .limit(limit * 2)
            .lean();
        const projects = [];
        for (const project of projectsRaw) {
            if (await belongsToWorkspace(project.createdBy, project.workspace)) {
                projects.push({ _id: project._id, name: project.name });
                if (projects.length >= limit)
                    break;
            }
        }
        // --- Personas ---
        const Persona = (await Promise.resolve().then(() => __importStar(require("../models/persona.model")))).default;
        const personasRaw = await Persona.find({ name: regex })
            .select("_id name createdBy workspace")
            .populate({ path: "createdBy", select: "_id" })
            .limit(limit * 2)
            .lean();
        const personas = [];
        for (const persona of personasRaw) {
            if (await belongsToWorkspace(persona.createdBy, persona.workspace)) {
                personas.push({ _id: persona._id, name: persona.name });
                if (personas.length >= limit)
                    break;
            }
        }
        // --- BatchPersonas ---
        const BatchPersona = (await Promise.resolve().then(() => __importStar(require("../models/batchPersona.model")))).default;
        const batchRaw = await BatchPersona.find({ name: regex })
            .select("_id name createdBy workspace")
            .populate({ path: "createdBy", select: "_id" })
            .limit(limit * 2)
            .lean();
        const batchpersonas = [];
        for (const batch of batchRaw) {
            if (await belongsToWorkspace(batch.createdBy, batch.workspace)) {
                batchpersonas.push({ _id: batch._id, name: batch.name });
                if (batchpersonas.length >= limit)
                    break;
            }
        }
        res.json({ tests, projects, personas, batchpersonas });
    }
    catch (err) {
        console.error("searchNames error", err);
        (0, errors_1.handleUnexpectedError)(res, err, 'Name search failed');
    }
};
exports.searchNames = searchNames;
