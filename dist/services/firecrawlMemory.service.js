"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.addBestPracticeMemory = addBestPracticeMemory;
exports.searchBestPracticeMemories = searchBestPracticeMemories;
const uxUiBestPractice_model_1 = __importDefault(require("../models/uxUiBestPractice.model"));
const openai_1 = __importDefault(require("openai"));
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const COLLECTION = process.env.UX_UI_BEST_PRACTICES;
const EMBEDDING_MODEL = 'text-embedding-3-small';
const openai = new openai_1.default({ apiKey: OPENAI_API_KEY });
/**
 * Add a best practice to memory with embedding
 */
async function addBestPracticeMemory({ title, content }) {
    const text = `${title}\n${content}`;
    const embeddingRes = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        input: text,
    });
    const embedding = embeddingRes.data[0].embedding;
    const doc = await uxUiBestPractice_model_1.default.create({
        title,
        content,
        embedding,
        timestamp: new Date(),
    });
    return doc;
}
/**
 * Search best practices by semantic similarity
 */
async function searchBestPracticeMemories({ query, topK = 5 }) {
    const embeddingRes = await openai.embeddings.create({
        model: EMBEDDING_MODEL,
        input: query,
    });
    const embedding = embeddingRes.data[0].embedding;
    // MongoDB Atlas Vector Search aggregation
    const pipeline = [
        { $search: {
                index: COLLECTION,
                knnBeta: {
                    vector: embedding,
                    path: 'embedding',
                    k: topK,
                },
            },
        },
        { $limit: topK },
        { $project: { title: 1, content: 1, timestamp: 1, score: { $meta: 'searchScore' } } },
    ];
    const results = await uxUiBestPractice_model_1.default.aggregate(pipeline).exec();
    return results;
}
