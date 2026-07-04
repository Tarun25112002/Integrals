import express from "express";
import connectDB from "./configs/mongodb.js";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import "./configs/env.js";
import "./configs/cloudinary.js";
import { stripeWebhooks } from "./controllers/webhooks.js";
import { sanitizeRequest, notFound, errorHandler } from "./middlewares/security.js";
import { optionalAuth } from "./middlewares/authMiddleware.js";
import authRouter from "./routes/authRoutes.js";
import educatorRouter from "./routes/educatorRoutes.js";
import courseRouter from "./routes/courseRoutes.js";
import userRouter from "./routes/userRoutes.js";
import chatbotRouter from "./routes/chatbotRoutes.js";
import ragRouter from "./routes/ragRoutes.js";
import testRouter from "./routes/testRoutes.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("FATAL: JWT_SECRET is missing or too short (min 32 chars).");
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(helmet());

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow same-origin/curl requests (no Origin header) and whitelisted origins
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);

await connectDB();

const PORT = process.env.PORT || 5000;

// Stripe needs the raw body for signature verification - keep before json parsing
app.post("/stripe", express.raw({ type: "application/json" }), stripeWebhooks);

app.use(express.json({ limit: "1mb" }));
app.use(sanitizeRequest);

// Global API rate limit (generous; auth endpoints have their own stricter limit)
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { success: false, message: "Too many requests. Slow down." },
  })
);

app.get("/", (_req, res) => {
  res.json({ success: true, message: "Integrals LMS API is running" });
});

app.use("/api/auth", authRouter);
app.use("/api/educator", educatorRouter);
app.use("/api/course", optionalAuth, courseRouter);
app.use("/api/user", userRouter);
app.use("/api/chatbot", chatbotRouter);
app.use("/api/rag", ragRouter);
app.use("/api/test", testRouter);

app.use(notFound);
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Server running on ${PORT}`);
});
