import express from "express";
import {
  askQuestion,
  storeTranscription,
  getTranscription,
  getSession,
  likeMessage,
  clearSession,
} from "../controllers/chatbotController.js";
import { requireAuth, protectEducator } from "../middlewares/authMiddleware.js";

const chatbotRouter = express.Router();

// Ask a question about the video content (signed-in users only)
chatbotRouter.post("/ask", requireAuth, askQuestion);

// Chat session persistence (signed-in users) — history, likes, clear
chatbotRouter.get("/session/:courseId/:lectureId", requireAuth, getSession);
chatbotRouter.post("/session/like", requireAuth, likeMessage);
chatbotRouter.delete("/session/:courseId/:lectureId", requireAuth, clearSession);

// Store transcription for a lecture (educators only)
chatbotRouter.post("/transcription", protectEducator, storeTranscription);

// Get transcription for a lecture (signed-in users)
chatbotRouter.get(
  "/transcription/:courseId/:lectureId",
  requireAuth,
  getTranscription
);

export default chatbotRouter;
