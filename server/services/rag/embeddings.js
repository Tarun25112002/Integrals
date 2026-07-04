// Gemini embeddings with throttling and backoff.
// Current embedding models (gemini-embedding-001 / gemini-embedding-2) only
// support single embedContent calls, so ingestion embeds chunk-by-chunk behind
// a rate limiter to stay inside free-tier RPM caps.

import { GoogleGenerativeAI } from "@google/generative-ai";
import {
  getLimiter,
  withBackoff,
  isRateLimitError,
  isTransientError,
  markCooldown,
  isCoolingDown,
  parseRetryDelayMs,
} from "./rateLimiter.js";

const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const EMBED_RPM = Number(process.env.RAG_EMBED_RPM) || 60;
// 768 keeps stored vectors small; gemini-embedding-001 supports 128-3072.
const EMBED_DIMENSIONS = Number(process.env.RAG_EMBED_DIMENSIONS) || 768;
const MAX_CHARS = 6000; // stay under the embedding model's token limit

let genAI = null;
const getModel = () => {
  if (!process.env.GEMINI_API_KEY) return null;
  if (!genAI) genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  return genAI.getGenerativeModel({ model: EMBEDDING_MODEL });
};

export const embeddingsAvailable = () => Boolean(process.env.GEMINI_API_KEY);

export const getEmbeddingModelName = () => EMBEDDING_MODEL;

const EMBED_KEY = `embed:${EMBEDDING_MODEL}`;

const limiter = () => getLimiter(EMBED_KEY, EMBED_RPM);

const retryOpts = (label) => ({
  retries: 3,
  baseDelayMs: 2000,
  maxDelayMs: 30_000,
  shouldRetry: (err) => isRateLimitError(err) || isTransientError(err),
  label,
});

// Truncated (Matryoshka) embeddings are not unit-normalized; normalize so
// dot-product and cosine backends both behave.
const normalize = (values) => {
  let norm = 0;
  for (const v of values) norm += v * v;
  norm = Math.sqrt(norm);
  if (!norm) return values;
  return values.map((v) => v / norm);
};

const embedOne = async (model, text, taskType, label, opts = null) => {
  await limiter().acquire();
  try {
    const result = await withBackoff(
      () =>
        model.embedContent({
          content: { parts: [{ text: String(text).slice(0, MAX_CHARS) }] },
          taskType,
          outputDimensionality: EMBED_DIMENSIONS,
        }),
      opts || retryOpts(label)
    );
    return normalize(result.embedding.values);
  } catch (error) {
    if (isRateLimitError(error)) {
      markCooldown(EMBED_KEY, parseRetryDelayMs(error) || 60_000);
    }
    throw error;
  }
};

// Embed an array of document texts. Returns an array of vectors (same order).
export const embedTexts = async (texts, { taskType = "RETRIEVAL_DOCUMENT" } = {}) => {
  const model = getModel();
  if (!model) throw new Error("Embeddings unavailable: GEMINI_API_KEY not set");

  const vectors = [];
  for (let i = 0; i < texts.length; i++) {
    vectors.push(
      await embedOne(model, texts[i], taskType, `embed chunk ${i + 1}/${texts.length}`)
    );
  }
  return vectors;
};

// Embed a single search query. Unlike ingestion (a background job that can
// afford to wait out rate limits), query embedding sits on the request path —
// fail fast on rate limits so retrieval drops to keyword search immediately.
export const embedQuery = async (text) => {
  const model = getModel();
  if (!model) throw new Error("Embeddings unavailable: GEMINI_API_KEY not set");
  if (isCoolingDown(EMBED_KEY)) {
    throw new Error("Embedding model is cooling down after a rate limit");
  }
  return embedOne(model, text, "RETRIEVAL_QUERY", "embed query", {
    retries: 1,
    baseDelayMs: 1000,
    maxDelayMs: 4000,
    shouldRetry: (err) => isTransientError(err) && !isRateLimitError(err),
    label: "embed query",
  });
};
