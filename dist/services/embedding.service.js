"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateEmbedding = generateEmbedding;
const openai_1 = __importDefault(require("openai"));
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'text-embedding-3-small';
const openai = new openai_1.default({ apiKey: OPENAI_API_KEY });
/**
 * Generate an embedding vector for the provided text using OpenAI.
 * Falls back to empty array on failure so write operations don\'t crash.
 */
async function generateEmbedding(text) {
    try {
        const res = await openai.embeddings.create({
            model: EMBEDDING_MODEL,
            input: text,
        });
        return res.data[0].embedding;
    }
    catch (err) {
        console.error('Embedding generation failed:', err);
        return [];
    }
}
