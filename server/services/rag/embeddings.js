// Gemini embeddings with batching, throttling and backoff.
// Free tier is generous for embeddings, but we still keep a limiter so bulk
// ingestion cannot burst past the RPM cap.

import { GoogleGenerativeAI } from "@google/generative-ai";
import { getLimiter, withBackoff, isRateLimitError, isTransientError } from "./rateLimiter.js";

const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "text-embedding-004";
const EMBED_RPM = Number(process.env.RAG_EMBED_RPM) || 60;
const BATCH_SIZE = 100; // batchEmbedContents maximum
const MAX_CHARS = 6000; // stay under the embedding model's token limit

let genAI = null;
const getModel = () => {
  if (!process.env.GEMINI_API_KEY) return null;
  if (!genAI) genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  return genAI.getGenerativeModel({ model: EMBEDDING_MODEL });
};

export const embeddingsAvailable = () => Boolean(process.env.GEMINI_API_KEY);

export const getEmbeddingModelName = () => EMBEDDING_MODEL;

const limiter = () => getLimiter(`embed:${EMBEDDING_MODEL}`, EMBED_RPM);

const retryOpts = (label) => ({
  retries: 3,
  baseDelayMs: 2000,
  maxDelayMs: 30_000,
  shouldRetry: (err) => isRateLimitError(err) || isTransientError(err),
  label,
});

// Embed an array of document texts. Returns an array of vectors (same order).
export const embedTexts = async (texts, { taskType = "RETRIEVAL_DOCUMENT" } = {}) => {
  const model = getModel();
  if (!model) throw new Error("Embeddings unavailable: GEMINI_API_KEY not set");

  const vectors = [];
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    await limiter().acquire();
    const result = await withBackoff(
      () =>
        model.batchEmbedContents({
          requests: batch.map((text) => ({
            model: `models/${EMBEDDING_MODEL}`,
            content: { parts: [{ text: String(text).slice(0, MAX_CHARS) }] },
            taskType,
          })),
        }),
      retryOpts(`embed batch ${i / BATCH_SIZE + 1}`)
    );
    for (const embedding of result.embeddings) {
      vectors.push(embedding.values);
    }
  }
  return vectors;
};

// Embed a single search query.
export const embedQuery = async (text) => {
  const model = getModel();
  if (!model) throw new Error("Embeddings unavailable: GEMINI_API_KEY not set");
  await limiter().acquire();
  const result = await withBackoff(
    () =>
      model.embedContent({
        content: { parts: [{ text: String(text).slice(0, MAX_CHARS) }] },
        taskType: "RETRIEVAL_QUERY",
      }),
    retryOpts("embed query")
  );
  return result.embedding.values;
};
