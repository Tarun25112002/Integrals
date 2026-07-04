// One-time migration: copy embedded chunks from MongoDB (RagChunk) into
// Pinecone. Needed after switching RAG_VECTOR_BACKEND from mongo -> pinecone,
// since previously ingested content otherwise becomes invisible to retrieval.
// Orphaned chunks (course deleted) are removed instead of migrated.
// Run with: node scripts/migrate-vectors-to-pinecone.js
import "../configs/env.js";
import connectDB from "../configs/mongodb.js";
import RagChunk from "../models/RagChunk.js";
import Course from "../models/Course.js";
import { upsertChunks, getBackendName } from "../services/rag/vectorStore.js";

if (getBackendName() !== "pinecone") {
  console.error(
    "Vector backend is not pinecone (set PINECONE_API_KEY + PINECONE_INDEX). Nothing to migrate."
  );
  process.exit(1);
}

await connectDB();

const chunks = await RagChunk.find().lean();
console.log(`Found ${chunks.length} chunks in MongoDB.`);

const courseIds = [...new Set(chunks.map((c) => String(c.courseId)))];
const existing = new Set(
  (await Course.find({ _id: { $in: courseIds } }).select("_id").lean()).map((c) =>
    String(c._id)
  )
);

const live = chunks.filter((c) => existing.has(String(c.courseId)));
const orphaned = chunks.filter((c) => !existing.has(String(c.courseId)));

if (orphaned.length) {
  console.log(`Deleting ${orphaned.length} orphaned chunks (course no longer exists)...`);
  await RagChunk.deleteMany({ _id: { $in: orphaned.map((c) => c._id) } });
}

console.log(`Migrating ${live.length} chunks to Pinecone...`);
await upsertChunks(
  live.map((c) => ({
    chunkId: c.chunkId,
    courseId: c.courseId,
    sourceType: c.sourceType,
    ...(c.lectureId ? { lectureId: c.lectureId } : {}),
    ...(c.documentId ? { documentId: c.documentId } : {}),
    chunkIndex: c.chunkIndex,
    text: c.text,
    embedding: c.embedding,
    title: c.title,
    ...(Number.isFinite(c.startTime) ? { startTime: c.startTime } : {}),
    ...(Number.isFinite(c.endTime) ? { endTime: c.endTime } : {}),
  }))
);

console.log("Done. Mongo chunks are kept as a fallback copy.");
process.exit(0);
