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
  downloadNotePdf,
} from "../controllers/ragController.js";
import {
  protectEducator,
  requireAuth as protectUser,
} from "../middlewares/authMiddleware.js";
import uploadDocumentFile from "../configs/multerDocs.js";
import { apiThrottle } from "../services/rag/rateLimiter.js";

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
ragRouter.get("/documents/:courseId", protectUser, listDocuments);
ragRouter.delete("/documents/:documentId", protectEducator, deleteDocument);

// --- Note generation (any signed-in user) ---
ragRouter.post("/notes/lecture", protectUser, apiThrottle(6), generateLectureNotes);
ragRouter.post("/notes/document", protectUser, apiThrottle(6), generateDocumentNotes);
ragRouter.get("/notes/:courseId/pdf", protectUser, downloadNotePdf);
ragRouter.get("/notes/:courseId", protectUser, getNote);

export default ragRouter;
