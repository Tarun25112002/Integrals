// Model chain with graceful fallback across free-tier providers.
// Order: Gemini models (primary) -> Groq models (fallback).
// Every call is throttled per-model and retried with exponential backoff;
// a rate-limited model is put on cooldown and the chain moves on.

import { GoogleGenerativeAI } from "@google/generative-ai";
import {
  getLimiter,
  markCooldown,
  isCoolingDown,
  cooldownRemainingMs,
  parseRetryDelayMs,
  isRateLimitError,
  isTransientError,
  withBackoff,
} from "./rateLimiter.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

// Conservative free-tier RPM defaults (overridable via RAG_MODEL_RPM JSON).
const DEFAULT_RPM = {
  "gemini-2.5-flash": 8,
  "gemini-2.5-flash-lite": 12,
  "gemini-2.0-flash": 12,
  "gemini-2.0-flash-lite": 12,
  "gemini-flash-latest": 8,
  "llama-3.3-70b-versatile": 25,
  "llama-3.1-8b-instant": 25,
};

const parseList = (value) =>
  String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const rpmOverrides = (() => {
  try {
    return process.env.RAG_MODEL_RPM ? JSON.parse(process.env.RAG_MODEL_RPM) : {};
  } catch {
    console.warn("[rag] RAG_MODEL_RPM is not valid JSON, ignoring");
    return {};
  }
})();

const rpmFor = (model, fallback = 8) =>
  Number(rpmOverrides[model]) || DEFAULT_RPM[model] || fallback;

let genAI = null;
const getGenAI = () => {
  if (!genAI && process.env.GEMINI_API_KEY) {
    genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  }
  return genAI;
};

// Build the fallback chain from env, with sensible free-tier defaults.
export const getModelChain = () => {
  const chain = [];
  if (process.env.GEMINI_API_KEY) {
    const geminiModels = parseList(process.env.GEMINI_MODELS);
    const defaults = [
      process.env.GEMINI_MODEL || "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
    ];
    const models = geminiModels.length ? geminiModels : defaults;
    for (const model of [...new Set(models)]) {
      chain.push({ provider: "gemini", model });
    }
  }
  if (process.env.GROQ_API_KEY) {
    const groqModels = parseList(process.env.GROQ_MODELS);
    const defaults = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
    const models = groqModels.length ? groqModels : defaults;
    for (const model of [...new Set(models)]) {
      chain.push({ provider: "groq", model });
    }
  }
  return chain;
};

export class ModelChainError extends Error {
  constructor(message, { retryAfterSeconds = null, causes = [] } = {}) {
    super(message);
    this.name = "ModelChainError";
    this.isModelChainError = true;
    this.retryAfterSeconds = retryAfterSeconds;
    this.causes = causes;
  }
}

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------
const callGemini = async (
  model,
  { prompt, system, temperature, maxOutputTokens, videoUrl }
) => {
  const ai = getGenAI();
  if (!ai) throw new Error("GEMINI_API_KEY not configured");
  const generativeModel = ai.getGenerativeModel({
    model,
    ...(system ? { systemInstruction: system } : {}),
  });
  const parts = [];
  if (videoUrl) {
    parts.push({ fileData: { fileUri: videoUrl, mimeType: "video/*" } });
  }
  parts.push({ text: prompt });
  const result = await generativeModel.generateContent({
    contents: [{ role: "user", parts }],
    generationConfig: { temperature, maxOutputTokens },
  });
  const text = result.response.text();
  if (!text || !text.trim()) throw new Error("Empty response from Gemini");
  return text;
};

const callGroq = async (model, { prompt, system, temperature, maxOutputTokens }) => {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY not configured");
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: prompt });
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: maxOutputTokens,
    }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const error = new Error(
      `Groq ${model} responded ${response.status}: ${body.slice(0, 400)}`
    );
    error.status = response.status;
    const retryAfter = Number(response.headers.get("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      error.retryAfterMs = retryAfter * 1000;
    }
    throw error;
  }
  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text || !text.trim()) throw new Error("Empty response from Groq");
  return text;
};

// ---------------------------------------------------------------------------
// generateText: walk the chain until one model succeeds
// ---------------------------------------------------------------------------
export const generateText = async ({
  prompt,
  system = null,
  temperature = 0.4,
  maxOutputTokens = 4096,
  videoUrl = null, // only Gemini models can process video
}) => {
  const fullChain = getModelChain();
  const chain = videoUrl
    ? fullChain.filter((entry) => entry.provider === "gemini")
    : fullChain;

  if (chain.length === 0) {
    throw new ModelChainError(
      "No AI models configured. Set GEMINI_API_KEY (and optionally GROQ_API_KEY)."
    );
  }

  const causes = [];
  for (const { provider, model } of chain) {
    const key = `${provider}:${model}`;
    if (isCoolingDown(key)) {
      causes.push({ model: key, error: "cooling down after rate limit" });
      continue;
    }
    try {
      await getLimiter(key, rpmFor(model)).acquire();
      const text = await withBackoff(
        () =>
          provider === "gemini"
            ? callGemini(model, { prompt, system, temperature, maxOutputTokens, videoUrl })
            : callGroq(model, { prompt, system, temperature, maxOutputTokens }),
        {
          retries: 1,
          shouldRetry: (err) => isTransientError(err) && !isRateLimitError(err),
          label: key,
        }
      );
      return { text, provider, model };
    } catch (error) {
      causes.push({ model: key, error: error.message });
      if (isRateLimitError(error)) {
        const cooldownMs = parseRetryDelayMs(error) || 60_000;
        markCooldown(key, cooldownMs);
        console.warn(`[rag] ${key} rate-limited, cooling down ${cooldownMs}ms`);
      } else {
        console.warn(`[rag] ${key} failed: ${error.message}`);
      }
    }
  }

  // Everything failed: surface the shortest cooldown so clients can retry.
  const cooldownsMs = chain
    .map(({ provider, model }) => cooldownRemainingMs(`${provider}:${model}`))
    .filter((ms) => ms > 0);
  const retryAfterSeconds = cooldownsMs.length
    ? Math.ceil(Math.min(...cooldownsMs) / 1000)
    : null;
  throw new ModelChainError(
    "All AI models are currently unavailable or rate-limited.",
    { retryAfterSeconds, causes }
  );
};
