import express from "express";
import {
  ingestLecture,
  getIngestStatus,
  uploadDocument,
  listDocuments,
  deleteDocument,
  generateLectureNotes,
  generateDocumentNotes,
  getNote,
} from "../controllers/ragController.js";
import { protectEducator } from "../middlewares/authMiddleware.js";
import uploadDocumentFile from "../configs/multerDocs.js";
import { apiThrottle } from "../services/rag/rateLimiter.js";

// Requires any signed-in user (students generating notes, etc.)
const protectUser = (req, res, next) => {
  let userId = null;
  try {
    userId = req.auth()?.userId;
  } catch {
    userId = null;
  }
  if (!userId) {
    return res
      .status(401)
      .json({ success: false, message: "Not authenticated. Please sign in." });
  }
  next();
};

const ragRouter = express.Router();

// --- Video transcript ingestion (educator only) ---
ragRouter.post("/ingest/lecture", protectEducator, apiThrottle(10), ingestLecture);
ragRouter.get("/ingest/status/:courseId", protectEducator, getIngestStatus);

// --- Course documents ---
ragRouter.post(
  "/documents",
  protectEducator,
  uploadDocumentFile.single("document"),
  apiThrottle(10),
  uploadDocument
);
ragRouter.get("/documents/:courseId", listDocuments);
ragRouter.delete("/documents/:documentId", protectEducator, deleteDocument);

// --- Note generation (any signed-in user) ---
ragRouter.post("/notes/lecture", protectUser, apiThrottle(6), generateLectureNotes);
ragRouter.post("/notes/document", protectUser, apiThrottle(6), generateDocumentNotes);
ragRouter.get("/notes/:courseId", getNote);

export default ragRouter;
