import express from "express";
import {
  askQuestion,
  storeTranscription,
  getTranscription,
} from "../controllers/chatbotController.js";
import { requireAuth, protectEducator } from "../middlewares/authMiddleware.js";

const chatbotRouter = express.Router();

// Ask a question about the video content (signed-in users only)
chatbotRouter.post("/ask", requireAuth, askQuestion);

// Store transcription for a lecture (educators only)
chatbotRouter.post("/transcription", protectEducator, storeTranscription);

// Get transcription for a lecture (signed-in users)
chatbotRouter.get(
  "/transcription/:courseId/:lectureId",
  requireAuth,
  getTranscription
);

export default chatbotRouter;
