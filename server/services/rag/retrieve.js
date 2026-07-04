// Retrieval: embed the question, pull the most relevant chunks from the
// vector store (current lecture's transcript + course documents), and fall
// back to keyword ranking when embeddings are unavailable.

import Transcription from "../../models/Transcription.js";
import CourseDocument from "../../models/CourseDocument.js";
import { embedQuery, embeddingsAvailable } from "./embeddings.js";
import { queryChunks } from "./vectorStore.js";
import { chunkText } from "./chunker.js";

const MIN_SCORE = 0.3;

// Keyword fallback (no embeddings): term-overlap ranking, like the original
// chatbot implementation but across transcript + documents.
const keywordFallback = async ({ courseId, lectureId, question, topK }) => {
  const terms = String(question || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);

  const candidates = [];

  const transcription = lectureId
    ? await Transcription.findOne({ courseId, lectureId }).lean()
    : null;
  if (transcription?.content) {
    for (const text of chunkText(transcription.content, { chunkSize: 1200 })) {
      candidates.push({
        text,
        sourceType: "lecture",
        title: transcription.lectureTitle,
        lectureId,
      });
    }
  }

  const documents = await CourseDocument.find({ courseId, status: "ready" })
    .select("+text title")
    .lean();
  for (const doc of documents) {
    if (!doc.text) continue;
    for (const text of chunkText(doc.text, { chunkSize: 1200 }).slice(0, 200)) {
      candidates.push({
        text,
        sourceType: "document",
        title: doc.title,
        documentId: String(doc._id),
      });
    }
  }

  const scored = candidates
    .map((c) => {
      const words = new Set(c.text.toLowerCase().split(/[^a-z0-9]+/));
      const score = terms.reduce((acc, t) => acc + (words.has(t) ? 1 : 0), 0);
      return { ...c, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return {
    hits: scored,
    hasTranscript: Boolean(transcription?.content),
    usedVectorSearch: false,
  };
};

// Main entry. Returns { hits, hasTranscript, usedVectorSearch }.
export const retrieveContext = async ({
  courseId,
  lectureId = null,
  question,
  topK = 6,
}) => {
  if (!embeddingsAvailable()) {
    return keywordFallback({ courseId, lectureId, question, topK });
  }

  try {
    const vector = await embedQuery(question);
    const scopes = [{ sourceType: "document" }];
    if (lectureId) scopes.unshift({ sourceType: "lecture", lectureId });
    else scopes.unshift({ sourceType: "lecture" });

    const hits = (
      await queryChunks({ vector, courseId, scopes, topK: topK + 2 })
    ).filter((h) => h.score >= MIN_SCORE);

    const hasTranscript = lectureId
      ? Boolean(
          await Transcription.exists({ courseId, lectureId })
        )
      : hits.some((h) => h.sourceType === "lecture");

    if (!hits.length) {
      // Vector store may simply be empty (nothing ingested yet); try keywords.
      return keywordFallback({ courseId, lectureId, question, topK });
    }

    return { hits: hits.slice(0, topK), hasTranscript, usedVectorSearch: true };
  } catch (error) {
    console.warn(`[rag] vector retrieval failed (${error.message}); using keyword fallback`);
    return keywordFallback({ courseId, lectureId, question, topK });
  }
};

// Format retrieved hits into a context block + human-readable source list.
export const formatContext = (hits) => {
  const blocks = hits.map((hit, i) => {
    const label =
      hit.sourceType === "lecture"
        ? `Video transcript${hit.title ? ` — "${hit.title}"` : ""}`
        : `Document${hit.title ? ` — "${hit.title}"` : ""}`;
    return `[Source ${i + 1}: ${label}]\n${hit.text}`;
  });
  const sources = hits.map((hit) => ({
    type: hit.sourceType,
    title: hit.title || (hit.sourceType === "lecture" ? "Video transcript" : "Document"),
    ...(Number.isFinite(hit.startTime) ? { startTime: hit.startTime } : {}),
    ...(hit.documentId ? { documentId: hit.documentId } : {}),
  }));
  // Dedupe sources by type+title+startTime for display.
  const seen = new Set();
  const uniqueSources = sources.filter((s) => {
    const key = `${s.type}:${s.title}:${s.startTime ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { contextText: blocks.join("\n\n---\n\n"), sources: uniqueSources };
};
