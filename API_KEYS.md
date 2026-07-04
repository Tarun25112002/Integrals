# API Keys & Environment Variables

Everything the platform needs, grouped by feature. Server vars go in
`server/.env`, client vars in `client/.env`.

## Server (`server/.env`)

### Core (required — app won't run without these)

| Variable | What it's for | Where to get it |
| --- | --- | --- |
| `MONGODB_URI` | Database (users, courses, transcripts, tests) | [MongoDB Atlas](https://cloud.mongodb.com) → free M0 cluster |
| `JWT_SECRET` | Signs login tokens (min 32 chars) | Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `JWT_EXPIRES_IN` | Token lifetime (e.g. `7d`) | — |
| `PORT` | Server port (default 5000) | — |
| `ALLOWED_ORIGINS` | CORS whitelist, comma-separated (e.g. `http://localhost:5173`) | — |
| `CURRENCY` | Display currency code | — |

### AI features — RAG, chatbot, notes, tests (required for AI)

| Variable | What it's for | Where to get it |
| --- | --- | --- |
| `GEMINI_API_KEY` | **The main AI key**: chat answers, note generation, test generation & grading, embeddings, video transcription fallback | [Google AI Studio](https://aistudio.google.com/apikey) — free tier works |
| `GROQ_API_KEY` | Fallback text models (Llama) when Gemini is rate-limited — strongly recommended on free tier | [Groq Console](https://console.groq.com/keys) — free |
| `PINECONE_API_KEY` | Vector database for semantic search | [Pinecone](https://app.pinecone.io) — free tier |
| `PINECONE_INDEX` | Index name. **Must be dimension 768, metric cosine** (matches `gemini-embedding-001` at 768 dims) | Created in the Pinecone console |

Optional AI tuning: `GEMINI_MODEL` / `GEMINI_MODELS` (comma list),
`GROQ_MODELS`, `GEMINI_EMBEDDING_MODEL`, `RAG_EMBED_DIMENSIONS`,
`RAG_EMBED_RPM`, `RAG_MODEL_RPM` (JSON), `RAG_VECTOR_BACKEND`
(`mongo` | `pinecone`, auto-detects by default).

> If Pinecone is not configured, vectors are stored in MongoDB and similarity
> is computed in-process — fine for small deployments, no extra key needed.

### Payments (required to sell courses)

| Variable | What it's for | Where to get it |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Charging for course purchases | [Stripe dashboard](https://dashboard.stripe.com/apikeys) |
| `STRIPE_PUBLISHABLE_KEY` | Client-side Stripe | Same page |
| `STRIPE_WEBHOOK_SECRET` | Verifies `/stripe` webhook signatures (enrollment after payment) | Stripe → Developers → Webhooks (or `stripe listen` locally) |

### Media uploads (required for course thumbnails)

| Variable | What it's for | Where to get it |
| --- | --- | --- |
| `CLOUDINARY_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Course thumbnail hosting | [Cloudinary console](https://console.cloudinary.com) — free tier |

### Email (required for password reset + welcome emails)

Currently **not configured** — this is why emails don't send. Until these are
set, emails are printed to the server console instead. Any SMTP provider
works; two easy options:

- **Brevo** (free 300 emails/day): [brevo.com](https://www.brevo.com) → SMTP & API →
  `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`
- **Gmail**: enable 2-Step Verification, then create an
  [App Password](https://myaccount.google.com/apppasswords) →
  `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=you@gmail.com`,
  `SMTP_PASS=<16-char app password>`

| Variable | What it's for |
| --- | --- |
| `SMTP_HOST` | SMTP server hostname |
| `SMTP_PORT` | 587 (STARTTLS) or 465 (TLS) |
| `SMTP_USER` | SMTP username / email |
| `SMTP_PASS` | SMTP password / app password / API key |
| `EMAIL_FROM` | From header, e.g. `"Integrals" <no-reply@yourdomain.com>` |
| `CLIENT_URL` | Base URL used in reset links (falls back to first `ALLOWED_ORIGINS`) |

A commented template for these is already at the bottom of `server/.env` —
fill it in and restart the server.

### Legacy (no longer used by the custom JWT auth flow)

`CLERK_WEBHOOK_SECRET`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` — safe to
remove once you're sure nothing else depends on Clerk.

## Client (`client/.env`)

| Variable | What it's for |
| --- | --- |
| `VITE_BACKEND_URL` | Backend base URL (e.g. `http://localhost:5001`) |
| `VITE_CURRENCY` | Display currency symbol/code |
| `VITE_CLERK_PUBLISHABLE_KEY` | Legacy — unused by the JWT auth flow |

## Quick health check

Run `node rag-diagnose.js` inside `server/` — it verifies every key above
(env presence, Gemini generation, Groq fallback, embeddings, Pinecone index
dimension/connectivity, a full vector round-trip, and YouTube transcript
fetching) and prints a ✅/❌ per item.
