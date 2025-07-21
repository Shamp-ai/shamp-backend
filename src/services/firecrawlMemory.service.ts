import UxUiBestPractice from '../models/uxUiBestPractice.model';
import OpenAI from 'openai';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY!;
const COLLECTION = process.env.UX_UI_BEST_PRACTICES as string;
const EMBEDDING_MODEL = 'text-embedding-3-small';
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

/**
 * Add a best practice to memory with embedding
 */
export async function addBestPracticeMemory({ title, content }: {
  title: string;
  content: string;
}) {
  const text = `${title}\n${content}`;
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
  });
  const embedding = embeddingRes.data[0].embedding;
  const doc = await UxUiBestPractice.create({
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
export async function searchBestPracticeMemories({ query, topK = 5 }: { query: string; topK?: number }) {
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
  const results = await UxUiBestPractice.aggregate(pipeline).exec();
  return results;
} 