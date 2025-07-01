import OpenAI from 'openai';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY!;
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'text-embedding-3-small';

const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

/**
 * Generate an embedding vector for the provided text using OpenAI.
 * Falls back to empty array on failure so write operations don\'t crash.
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  try {
    const res = await openai.embeddings.create({
      model: EMBEDDING_MODEL,
      input: text,
    });
    return res.data[0].embedding;
  } catch (err) {
    console.error('Embedding generation failed:', err);
    return [];
  }
} 