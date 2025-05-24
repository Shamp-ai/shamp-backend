import { MongoClient } from 'mongodb';
import OpenAI from 'openai';

const MONGODB_URI = process.env.MONGODB_URI!;
const DB_NAME = process.env.MONGODB_DB || 'test';
const COLLECTION = process.env.AGENT_MEMORY_COLLECTION || 'agent_memories';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY!;
const EMBEDDING_MODEL = 'text-embedding-3-small';

const client = new MongoClient(MONGODB_URI);
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });
let isConnected = false;

async function getCollection() {
  if (!isConnected) {
    await client.connect();
    isConnected = true;
  }
  return client.db(DB_NAME).collection(COLLECTION);
}

export async function addMemory({ testRunId, personaId, text, type, timestamp }: {
  testRunId: string;
  personaId: string;
  text: string;
  type?: string;
  timestamp?: Date;
}) {
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
  });
  const embedding = embeddingRes.data[0].embedding;
  const doc = {
    testRunId,
    personaId,
    text,
    embedding,
    type,
    timestamp: timestamp || new Date(),
  };
  const col = await getCollection();
  await col.insertOne(doc);
  return doc;
}

export async function searchMemories({ testRunId, query, topK = 5 }: {
  testRunId: string;
  query: string;
  topK?: number;
}) {
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: query,
  });
  const embedding = embeddingRes.data[0].embedding;
  const col = await getCollection();
  // MongoDB Atlas Vector Search aggregation
  const pipeline = [
    { $search: {
        index: 'agent-memories', // or your vector index name
        knnBeta: {
          vector: embedding,
          path: 'embedding',
          k: topK,
          filter: { testRunId },
        },
      },
    },
    { $limit: topK },
    { $project: { text: 1, type: 1, timestamp: 1, score: { $meta: 'searchScore' } } },
  ];
  const results = await col.aggregate(pipeline).toArray();
  return results;
}

export async function addChatMessage({ testRunId, personaId, text, role = 'user', timestamp }: {
  testRunId: string;
  personaId: string;
  text: string;
  role?: 'user' | 'agent';
  timestamp?: Date;
}) {
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
  });
  const embedding = embeddingRes.data[0].embedding;
  const doc = {
    testRunId,
    personaId,
    text,
    embedding,
    type: 'chat',
    role,
    timestamp: timestamp || new Date(),
  };
  const col = await getCollection();
  await col.insertOne(doc);
  return doc;
} 