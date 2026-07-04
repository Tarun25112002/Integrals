// Vector store abstraction with two backends:
//   - "mongo"    (default): chunks + embeddings live in MongoDB, similarity is
//                 computed in-process. Zero extra infrastructure; fine for
//                 course-sized corpora because queries are filtered per course.
//   - "pinecone": used automatically when PINECONE_API_KEY and PINECONE_INDEX
//                 are set. Talks to Pinecone's REST API directly (no SDK).
// Select explicitly with RAG_VECTOR_BACKEND=mongo|pinecone.

import RagChunk from "../../models/RagChunk.js";
import { withBackoff } from "./rateLimiter.js";

export const getBackendName = () => {
  const configured = (process.env.RAG_VECTOR_BACKEND || "auto").toLowerCase();
  if (configured === "mongo" || configured === "pinecone") return configured;
  return process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX
    ? "pinecone"
    : "mongo";
};

// Deterministic chunk id so re-ingestion overwrites instead of duplicating.
export const buildChunkId = ({ sourceType, courseId, lectureId, documentId, chunkIndex }) =>
  sourceType === "lecture"
    ? `lecture:${courseId}:${lectureId}:${chunkIndex}`
    : `document:${documentId}:${chunkIndex}`;

const cosineSimilarity = (a, b) => {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

// ---------------------------------------------------------------------------
// Mongo backend
// ---------------------------------------------------------------------------
const mongoBackend = {
  async upsert(records) {
    if (!records.length) return;
    await RagChunk.bulkWrite(
      records.map((r) => ({
        replaceOne: {
          filter: { chunkId: r.chunkId },
          replacement: r,
          upsert: true,
        },
      }))
    );
  },

  // scopes: [{ sourceType: 'lecture', lectureId }, { sourceType: 'document' }]
  async query({ vector, courseId, scopes, topK }) {
    const filter = { courseId };
    if (scopes?.length) filter.$or = scopes;
    const candidates = await RagChunk.find(filter)
      .select("text embedding sourceType lectureId documentId title startTime chunkIndex")
      .lean();
    return candidates
      .map((c) => ({
        text: c.text,
        score: cosineSimilarity(vector, c.embedding),
        sourceType: c.sourceType,
        lectureId: c.lectureId,
        documentId: c.documentId ? String(c.documentId) : undefined,
        title: c.title,
        startTime: c.startTime,
        chunkIndex: c.chunkIndex,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  },

  async deleteWhere({ courseId, sourceType, lectureId, documentId }) {
    const filter = {};
    if (courseId) filter.courseId = courseId;
    if (sourceType) filter.sourceType = sourceType;
    if (lectureId) filter.lectureId = lectureId;
    if (documentId) filter.documentId = documentId;
    await RagChunk.deleteMany(filter);
  },
};

// ---------------------------------------------------------------------------
// Pinecone backend (REST, serverless indexes)
// ---------------------------------------------------------------------------
let pineconeHost = null;

const pineconeFetch = async (url, body, { ignoreStatus = [] } = {}) => {
  const response = await withBackoff(
    async () => {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Api-Key": process.env.PINECONE_API_KEY,
          "X-Pinecone-API-Version": "2025-01",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok && !ignoreStatus.includes(res.status)) {
        const text = await res.text().catch(() => "");
        const error = new Error(`Pinecone ${res.status}: ${text.slice(0, 300)}`);
        error.status = res.status;
        throw error;
      }
      return res;
    },
    { retries: 2, label: "pinecone request" }
  );
  return response.json().catch(() => ({}));
};

const getPineconeHost = async () => {
  if (pineconeHost) return pineconeHost;
  const index = process.env.PINECONE_INDEX;
  const res = await fetch(`https://api.pinecone.io/indexes/${index}`, {
    headers: {
      "Api-Key": process.env.PINECONE_API_KEY,
      "X-Pinecone-API-Version": "2025-01",
    },
  });
  if (!res.ok) {
    throw new Error(`Pinecone index "${index}" lookup failed (${res.status})`);
  }
  const data = await res.json();
  if (!data.host) throw new Error("Pinecone index host not found");
  pineconeHost = `https://${data.host}`;
  return pineconeHost;
};

const pineconeBackend = {
  async upsert(records) {
    if (!records.length) return;
    const host = await getPineconeHost();
    // Pinecone caps upsert payloads; send in batches of 100.
    for (let i = 0; i < records.length; i += 100) {
      const batch = records.slice(i, i + 100);
      await pineconeFetch(`${host}/vectors/upsert`, {
        vectors: batch.map((r) => ({
          id: r.chunkId,
          values: r.embedding,
          metadata: {
            courseId: String(r.courseId),
            sourceType: r.sourceType,
            ...(r.lectureId ? { lectureId: r.lectureId } : {}),
            ...(r.documentId ? { documentId: String(r.documentId) } : {}),
            chunkIndex: r.chunkIndex,
            text: r.text.slice(0, 3000),
            ...(r.title ? { title: r.title } : {}),
            ...(Number.isFinite(r.startTime) ? { startTime: r.startTime } : {}),
          },
        })),
      });
    }
  },

  async query({ vector, courseId, scopes, topK }) {
    const host = await getPineconeHost();
    const filter = { courseId: { $eq: String(courseId) } };
    if (scopes?.length) {
      filter.$or = scopes.map((scope) => {
        const clause = { sourceType: { $eq: scope.sourceType } };
        if (scope.lectureId) clause.lectureId = { $eq: scope.lectureId };
        if (scope.documentId) clause.documentId = { $eq: String(scope.documentId) };
        return clause;
      });
    }
    const data = await pineconeFetch(`${host}/query`, {
      vector,
      topK,
      filter,
      includeMetadata: true,
    });
    return (data.matches || []).map((m) => ({
      text: m.metadata?.text || "",
      score: m.score,
      sourceType: m.metadata?.sourceType,
      lectureId: m.metadata?.lectureId,
      documentId: m.metadata?.documentId,
      title: m.metadata?.title,
      startTime: m.metadata?.startTime,
      chunkIndex: m.metadata?.chunkIndex,
    }));
  },

  // Serverless Pinecone cannot delete by metadata filter, so we delete by the
  // deterministic ids (callers pass the known/maximum chunk count).
  async deleteWhere({ courseId, sourceType, lectureId, documentId, chunkCount }) {
    const host = await getPineconeHost();
    const count = Math.max(chunkCount || 0, 200);
    const ids = [];
    for (let i = 0; i < count; i++) {
      ids.push(buildChunkId({ sourceType, courseId, lectureId, documentId, chunkIndex: i }));
    }
    for (let i = 0; i < ids.length; i += 500) {
      await pineconeFetch(
        `${host}/vectors/delete`,
        { ids: ids.slice(i, i + 500) },
        { ignoreStatus: [404] } // 404 = namespace not found (empty index) — nothing to delete
      );
    }
  },
};

const backend = () => (getBackendName() === "pinecone" ? pineconeBackend : mongoBackend);

export const upsertChunks = (records) => backend().upsert(records);
export const queryChunks = (params) => backend().query(params);
export const deleteChunks = (params) => backend().deleteWhere(params);
