// End-to-end RAG diagnostics — run with: node rag-diagnose.js
// Tests each layer independently: Gemini generation, Groq fallback,
// embeddings, Pinecone index config, vector round-trip, YouTube captions.
import "./configs/env.js";

const ok = (label, extra = "") => console.log(`  ✅ ${label}${extra ? ` — ${extra}` : ""}`);
const fail = (label, err) => console.log(`  ❌ ${label} — ${err?.message || err}`);

// ---------------------------------------------------------------------------
console.log("\n[1] Environment variables");
const vars = [
  "MONGODB_URI", "GEMINI_API_KEY", "GROQ_API_KEY",
  "PINECONE_API_KEY", "PINECONE_INDEX", "JWT_SECRET",
  "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM",
];
for (const v of vars) {
  console.log(`  ${process.env[v] ? "✅" : "❌"} ${v}: ${process.env[v] ? "set" : "MISSING"}`);
}

// ---------------------------------------------------------------------------
console.log("\n[2] Gemini text generation (model chain)");
try {
  const { generateText } = await import("./services/rag/modelChain.js");
  const t0 = Date.now();
  const { text, provider, model } = await generateText({
    prompt: "Reply with exactly: WORKING",
    maxOutputTokens: 100,
  });
  ok("generateText", `${provider}/${model} in ${Date.now() - t0}ms → "${text.trim().slice(0, 40)}"`);
} catch (e) {
  fail("generateText", e);
  if (e.causes) e.causes.forEach((c) => console.log(`     cause: ${c.model}: ${String(c.error).slice(0, 200)}`));
}

// ---------------------------------------------------------------------------
console.log("\n[3] Groq direct");
try {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: "Reply with exactly: WORKING" }],
      max_tokens: 10,
    }),
  });
  const body = await res.json();
  if (res.ok) ok("groq", body.choices?.[0]?.message?.content?.trim());
  else fail("groq", `${res.status}: ${JSON.stringify(body).slice(0, 250)}`);
} catch (e) { fail("groq", e); }

// ---------------------------------------------------------------------------
console.log("\n[4] Gemini embeddings");
let embedDim = null;
try {
  const { embedQuery } = await import("./services/rag/embeddings.js");
  const v = await embedQuery("hello world");
  embedDim = v.length;
  ok("embedQuery", `dimension=${v.length}`);
} catch (e) { fail("embedQuery", e); }

// ---------------------------------------------------------------------------
console.log("\n[5] Pinecone index");
try {
  const res = await fetch(`https://api.pinecone.io/indexes/${process.env.PINECONE_INDEX}`, {
    headers: { "Api-Key": process.env.PINECONE_API_KEY, "X-Pinecone-API-Version": "2025-01" },
  });
  const data = await res.json();
  if (!res.ok) {
    fail("pinecone index lookup", `${res.status}: ${JSON.stringify(data).slice(0, 250)}`);
  } else {
    ok("index", `name=${data.name} dim=${data.dimension} metric=${data.metric} host=${data.host} status=${data.status?.state}`);
    if (embedDim && data.dimension !== embedDim) {
      console.log(`  ⚠️  DIMENSION MISMATCH: index=${data.dimension} vs embeddings=${embedDim} — upserts will fail!`);
    }
    // stats
    const s = await fetch(`https://${data.host}/describe_index_stats`, {
      method: "POST",
      headers: { "Api-Key": process.env.PINECONE_API_KEY, "X-Pinecone-API-Version": "2025-01", "Content-Type": "application/json" },
      body: "{}",
    });
    const stats = await s.json();
    console.log(`  ℹ️  vectors stored: ${stats.totalVectorCount ?? stats.total_vector_count ?? "?"}`);
  }
} catch (e) { fail("pinecone", e); }

// ---------------------------------------------------------------------------
console.log("\n[6] Vector store round-trip (upsert → query → delete)");
try {
  const { upsertChunks, queryChunks, deleteChunks, getBackendName } = await import("./services/rag/vectorStore.js");
  const { embedTexts, embedQuery } = await import("./services/rag/embeddings.js");
  console.log(`  backend: ${getBackendName()}`);
  const mongoose = (await import("mongoose")).default;
  if (getBackendName() === "mongo") await (await import("./configs/mongodb.js")).default();
  const courseId = "000000000000000000000001";
  const [vec] = await embedTexts(["Photosynthesis converts sunlight into chemical energy in plants."]);
  await upsertChunks([{
    chunkId: `lecture:${courseId}:diag:0`,
    courseId, sourceType: "lecture", lectureId: "diag", chunkIndex: 0,
    text: "Photosynthesis converts sunlight into chemical energy in plants.",
    embedding: vec, embeddingModel: "diag", title: "Diagnostic",
  }]);
  await new Promise((r) => setTimeout(r, 3000)); // pinecone eventual consistency
  const qv = await embedQuery("How do plants make energy from sunlight?");
  const hits = await queryChunks({
    vector: qv, courseId,
    scopes: [{ sourceType: "lecture", lectureId: "diag" }], topK: 3,
  });
  if (hits.length && hits[0].score > 0.3) ok("round-trip", `top score=${hits[0].score.toFixed(3)}`);
  else fail("round-trip", `no relevant hits returned (got ${hits.length})`);
  await deleteChunks({ courseId, sourceType: "lecture", lectureId: "diag", chunkCount: 1 });
} catch (e) { fail("vector round-trip", e); }

// ---------------------------------------------------------------------------
console.log("\n[7] YouTube captions (known-captioned video)");
try {
  const { fetchYouTubeTranscript } = await import("./services/rag/youtubeTranscript.js");
  const t0 = Date.now();
  // "Me at the zoo" — first YouTube video, has captions
  const r = await fetchYouTubeTranscript("https://www.youtube.com/watch?v=jNQXAC9IVRw");
  ok("transcript", `source=${r.source} words=${r.text.split(/\s+/).length} in ${Date.now() - t0}ms`);
} catch (e) { fail("youtube transcript", e); }

console.log("\nDone.");
process.exit(0);
