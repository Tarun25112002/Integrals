import express from "express";
import rateLimit from "express-rate-limit";
import {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  becomeEducator,
  forgotPassword,
  resetPassword,
} from "../controllers/authController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

// Brute-force protection on credential endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please try again in a few minutes.",
  },
});

// Tighter limit on reset requests: each one can trigger an outbound email
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many reset requests. Please try again in a few minutes.",
  },
});

const authRouter = express.Router();

authRouter.post("/register", authLimiter, register);
authRouter.post("/forgot-password", resetLimiter, forgotPassword);
authRouter.post("/reset-password", authLimiter, resetPassword);
authRouter.post("/login", authLimiter, login);
authRouter.get("/me", requireAuth, getMe);
authRouter.put("/profile", requireAuth, updateProfile);
authRouter.put("/change-password", requireAuth, authLimiter, changePassword);
authRouter.post("/become-educator", requireAuth, becomeEducator);

export default authRouter;
