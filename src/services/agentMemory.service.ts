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

/**
 * Add a memory (context, result, or step) to the memory store.
 * For step memories, pass only the evaluation_previous_goal as the text.
 */
export async function addMemory({ testId, testRunId, personaId, text, type, timestamp }: {
  testId: string;
  testRunId: string;
  personaId: string;
  text: string; // For step, this should be evaluation_previous_goal
  type?: string;
  timestamp?: Date;
}) {
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: text,
  });
  const embedding = embeddingRes.data[0].embedding;
  const doc = {
    testId,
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

export async function searchMemories({ testId, testRunId, query, topK = 5 }: {
  testId?: string;
  testRunId?: string;
  query: string;
  topK?: number;
}) {
  const embeddingRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: query,
  });
  const embedding = embeddingRes.data[0].embedding;
  const col = await getCollection();

  const vectorStage: any = {
    index: 'agent_memories',
    path: 'embedding',
    queryVector: embedding,
    numCandidates: topK * 5,
    limit: topK,
  };

  const pipeline = [
    { $vectorSearch: vectorStage },
    { $project: { text: 1, type: 1, timestamp: 1, score: { $meta: 'vectorSearchScore' } } },
  ];

  const results = await col.aggregate(pipeline).toArray();
  return results;
}

export async function addChatMessage({ testId, testRunId, personaId, text, role = 'user', timestamp }: {
  testId: string;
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
    testId,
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

export async function getChatHistory({ testId, testRunId, personaId }: {
  testId: string;
  testRunId?: string;
  personaId?: string;
}) {
  const col = await getCollection();
  const filter: any = { type: 'chat', testId };
  if (testRunId) filter.testRunId = testRunId;
  if (personaId) filter.personaId = personaId;
  return col.find(filter).sort({ timestamp: 1 }).toArray();
} 

/**
 * Permanently delete all agent/chat memories associated with the given test ids.
 * Used by the account-deletion flow.
 */
export async function deleteMemoriesByTestIds(testIds: string[]) {
  if (!testIds?.length) return 0;
  const col = await getCollection();
  const result = await col.deleteMany({ testId: { $in: testIds } });
  return result.deletedCount;
} 