// Rate limiting utilities for free-tier AI APIs.
// - Token-bucket limiter per model (requests per minute)
// - Cooldown registry so a rate-limited model is skipped by the chain
// - Exponential backoff with jitter for transient failures

const WINDOW_MS = 60_000;

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Token bucket (sliding window) limiter
// ---------------------------------------------------------------------------
class SlidingWindowLimiter {
  constructor(rpm) {
    this.rpm = Math.max(1, rpm);
    // Scheduled call times (past calls + future reservations), non-decreasing.
    this.slots = [];
  }

  prune(now) {
    while (this.slots.length && this.slots[0] <= now - WINDOW_MS) {
      this.slots.shift();
    }
  }

  // Reserve the next free slot and resolve true when it arrives. If the wait
  // would exceed maxWaitMs, reserves nothing and resolves false immediately —
  // callers (the model chain) use this to skip to the next provider instead
  // of queueing behind a saturated model.
  async acquire(maxWaitMs = Infinity) {
    const now = Date.now();
    this.prune(now);
    const at =
      this.slots.length < this.rpm
        ? now
        : Math.max(now, this.slots[this.slots.length - this.rpm] + WINDOW_MS + 50);
    if (at - now > maxWaitMs) return false;
    this.slots.push(at);
    if (at > now) await sleep(at - now);
    return true;
  }
}

const limiters = new Map();

export const getLimiter = (key, rpm) => {
  if (!limiters.has(key)) {
    limiters.set(key, new SlidingWindowLimiter(rpm));
  }
  return limiters.get(key);
};

// ---------------------------------------------------------------------------
// Cooldowns: when a model returns 429/quota errors we bench it for a while so
// the chain immediately falls through to the next model.
// ---------------------------------------------------------------------------
const cooldowns = new Map();

export const markCooldown = (key, ms) => {
  const until = Date.now() + Math.max(1000, ms);
  const existing = cooldowns.get(key) || 0;
  cooldowns.set(key, Math.max(existing, until));
};

export const cooldownRemainingMs = (key) => {
  const until = cooldowns.get(key);
  if (!until) return 0;
  const remaining = until - Date.now();
  if (remaining <= 0) {
    cooldowns.delete(key);
    return 0;
  }
  return remaining;
};

export const isCoolingDown = (key) => cooldownRemainingMs(key) > 0;

// ---------------------------------------------------------------------------
// Error helpers
// ---------------------------------------------------------------------------
export const parseRetryDelayMs = (error) => {
  const message = String(error?.message || "");
  // Gemini: "Please retry in 57.6s"
  const retryIn = message.match(/retry in\s+([0-9.]+)s/i);
  if (retryIn?.[1]) return Math.ceil(Number(retryIn[1]) * 1000);
  // Gemini RetryInfo: "retryDelay":"57s"
  const retryDelay = message.match(/"retryDelay"\s*:\s*"([0-9.]+)s"/i);
  if (retryDelay?.[1]) return Math.ceil(Number(retryDelay[1]) * 1000);
  // Generic Retry-After seconds attached by callers
  if (Number.isFinite(error?.retryAfterMs)) return error.retryAfterMs;
  return null;
};

export const isRateLimitError = (error) => {
  if (error?.status === 429) return true;
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("[429") ||
    message.includes("429 ") ||
    message.includes("too many requests") ||
    message.includes("resource_exhausted") ||
    message.includes("quota")
  );
};

// Daily (RPD) quota exhaustion: the model is dead until the quota resets, so
// a short cooldown just wastes a failed probe on every request.
// Gemini quota metrics look like "...GenerateRequestsPerDayPerProjectPerModel".
export const isDailyQuotaError = (error) => {
  const message = String(error?.message || "");
  return /per\s*day|PerDay|daily/i.test(message);
};

export const isTransientError = (error) => {
  if ([500, 502, 503, 504].includes(error?.status)) return true;
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("[500") ||
    message.includes("[503") ||
    message.includes("overloaded") ||
    message.includes("internal error") ||
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("socket") ||
    message.includes("timeout")
  );
};

// ---------------------------------------------------------------------------
// Exponential backoff with jitter
// ---------------------------------------------------------------------------
export const withBackoff = async (
  fn,
  {
    retries = 2,
    baseDelayMs = 1500,
    maxDelayMs = 20_000,
    shouldRetry = isTransientError,
    label = "operation",
  } = {}
) => {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt === retries || !shouldRetry(error)) throw error;
      const suggested = parseRetryDelayMs(error);
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitter = Math.random() * 0.3 * backoff;
      const delay = suggested
        ? Math.min(maxDelayMs, suggested)
        : Math.round(backoff + jitter);
      console.warn(
        `[rag] ${label} failed (attempt ${attempt + 1}/${
          retries + 1
        }), retrying in ${delay}ms: ${error.message}`
      );
      await sleep(delay);
    }
  }
  throw lastError;
};

// ---------------------------------------------------------------------------
// Lightweight inbound throttle middleware (per user/IP) so clients cannot
// bombard endpoints that spend AI quota.
// ---------------------------------------------------------------------------
const inboundHits = new Map();

export const apiThrottle = (maxPerMinute = 20) => (req, res, next) => {
  let userId = null;
  try {
    userId = req.auth?.()?.userId || null;
  } catch {
    userId = null;
  }
  const key = `${req.baseUrl}${req.path}:${userId || req.ip}`;
  const now = Date.now();
  const hits = (inboundHits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= maxPerMinute) {
    const retryAfterSeconds = Math.ceil(
      (WINDOW_MS - (now - hits[0])) / 1000
    );
    res.set("Retry-After", String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      message: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds,
    });
  }
  hits.push(now);
  inboundHits.set(key, hits);
  // Opportunistic cleanup to keep the map small
  if (inboundHits.size > 5000) {
    for (const [k, v] of inboundHits) {
      if (!v.some((t) => now - t < WINDOW_MS)) inboundHits.delete(k);
    }
  }
  next();
};
