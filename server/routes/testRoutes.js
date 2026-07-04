import express from "express";
import {
  generateTest,
  getTest,
  submitTest,
} from "../controllers/testController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { apiThrottle } from "../services/rag/rateLimiter.js";

const testRouter = express.Router();

// AI-generated lecture tests (any signed-in user)
testRouter.post("/generate", requireAuth, apiThrottle(6), generateTest);
testRouter.post("/submit", requireAuth, apiThrottle(10), submitTest);
testRouter.get("/:courseId", requireAuth, getTest);

export default testRouter;
