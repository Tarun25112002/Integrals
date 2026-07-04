// NoSQL-injection guard: strips Mongo operator keys ($gt, $where, ...)
// and dotted keys from user-supplied objects before they reach queries.
const cleanObject = (value, depth = 0) => {
  if (depth > 10 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => cleanObject(item, depth + 1));
  }
  const cleaned = {};
  for (const [key, val] of Object.entries(value)) {
    if (key.startsWith("$") || key.includes(".")) continue;
    cleaned[key] = cleanObject(val, depth + 1);
  }
  return cleaned;
};

export const sanitizeRequest = (req, _res, next) => {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    req.body = cleanObject(req.body);
  }
  if (req.params && typeof req.params === "object") {
    for (const key of Object.keys(req.params)) {
      const val = req.params[key];
      if (typeof val === "string" && (val.startsWith("$") || val.includes("{"))) {
        req.params[key] = val.replace(/[${}]/g, "");
      }
    }
  }
  // Express 5 computes req.query lazily; replace it with a sanitized copy
  const query = req.query;
  if (query && typeof query === "object") {
    Object.defineProperty(req, "query", {
      value: cleanObject(query),
      writable: false,
      configurable: true,
    });
  }
  next();
};

export const notFound = (req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
};

// Final error handler: log internally, never leak stack traces to clients
export const errorHandler = (err, _req, res, _next) => {
  console.error("Unhandled error:", err);
  if (res.headersSent) return;
  const status = err.status || err.statusCode || 500;
  const message =
    status < 500 && err.message ? err.message : "Something went wrong. Please try again.";
  res.status(status).json({ success: false, message });
};
