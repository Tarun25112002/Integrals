import mongoose from "mongoose";
import Course from "../models/Course.js";
import CourseDocument from "../models/CourseDocument.js";
import Transcription from "../models/Transcription.js";
import Note from "../models/Note.js";
import { ingestLectureVideo, ingestDocumentText } from "../services/rag/ingest.js";
import { extractTextFromFile, isSupportedDocument } from "../services/rag/documentParser.js";
import { deleteChunks, getBackendName } from "../services/rag/vectorStore.js";
import { generateNotesFromText } from "../services/rag/notes.js";
import { markdownToPdfBuffer } from "../services/rag/pdf.js";
import { ModelChainError } from "../services/rag/modelChain.js";

const badRequest = (res, message) =>
  res.status(400).json({ success: false, message });

const handleAiError = (res, error, fallbackMessage) => {
  if (error instanceof ModelChainError || error.isModelChainError) {
    if (error.retryAfterSeconds) {
      res.set("Retry-After", String(error.retryAfterSeconds));
    }
    return res.status(429).json({
      success: false,
      message: error.retryAfterSeconds
        ? `AI models are rate-limited. Please try again in ${error.retryAfterSeconds}s.`
        : "AI models are currently unavailable. Please try again shortly.",
      retryAfterSeconds: error.retryAfterSeconds,
    });
  }
  console.error(`[rag] ${fallbackMessage}:`, error);
  return res.status(500).json({
    success: false,
    message: fallbackMessage,
    error: error.message,
  });
};

// Loads the course and verifies the requester owns it (educator routes).
const getOwnedCourse = async (req, res, courseId) => {
  if (!mongoose.Types.ObjectId.isValid(courseId)) {
    badRequest(res, "Invalid course ID format");
    return null;
  }
  const course = await Course.findById(courseId);
  if (!course) {
    res.status(404).json({ success: false, message: "Course not found" });
    return null;
  }
  const userId = req.auth()?.userId;
  if (course.educator !== userId) {
    res.status(403).json({
      success: false,
      message: "You can only manage AI content for your own courses",
    });
    return null;
  }
  return course;
};

// ---------------------------------------------------------------------------
// Video transcript ingestion (educator)
// ---------------------------------------------------------------------------

// POST /api/rag/ingest/lecture  { courseId, lectureId, force? }
export const ingestLecture = async (req, res) => {
  try {
    const { courseId, lectureId, force } = req.body;
    if (!courseId || !lectureId) {
      return badRequest(res, "Missing required fields: courseId, lectureId");
    }
    const course = await getOwnedCourse(req, res, courseId);
    if (!course) return;

    const result = await ingestLectureVideo({
      course,
      lectureId,
      force: Boolean(force),
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    return handleAiError(res, error, "Failed to ingest lecture video");
  }
};

// GET /api/rag/ingest/status/:courseId — per-lecture transcript status
export const getIngestStatus = async (req, res) => {
  try {
    const { courseId } = req.params;
    const course = await getOwnedCourse(req, res, courseId);
    if (!course) return;

    const transcriptions = await Transcription.find({ courseId })
      .select("lectureId source embeddedChunkCount wordCount updatedAt")
      .lean();
    const byLecture = {};
    for (const t of transcriptions) {
      byLecture[t.lectureId] = {
        exists: true,
        source: t.source || "manual",
        embeddedChunkCount: t.embeddedChunkCount || 0,
        wordCount: t.wordCount || 0,
        updatedAt: t.updatedAt,
      };
    }
    return res.json({
      success: true,
      vectorBackend: getBackendName(),
      lectures: byLecture,
    });
  } catch (error) {
    return handleAiError(res, error, "Failed to get ingestion status");
  }
};

// ---------------------------------------------------------------------------
// Documents (educator upload/manage, students list)
// ---------------------------------------------------------------------------

// POST /api/rag/documents  (multipart: document, courseId, title?)
export const uploadDocument = async (req, res) => {
  let doc = null;
  try {
    const { courseId } = req.body;
    if (!req.file) return badRequest(res, "No file uploaded (field: document)");
    if (!courseId) return badRequest(res, "Missing required field: courseId");
    if (!isSupportedDocument(req.file.originalname)) {
      return badRequest(
        res,
        "Unsupported file type. Upload a PDF, DOC, DOCX, TXT or MD file."
      );
    }
    const course = await getOwnedCourse(req, res, courseId);
    if (!course) return;

    const { text, fileType } = await extractTextFromFile({
      buffer: req.file.buffer,
      fileName: req.file.originalname,
    });

    const title =
      (req.body.title || "").trim() ||
      req.file.originalname.replace(/\.[^.]+$/, "");

    doc = await CourseDocument.create({
      courseId: course._id,
      educator: req.auth().userId,
      title,
      fileName: req.file.originalname,
      fileType,
      status: "processing",
      text,
      textLength: text.length,
    });

    try {
      const { chunkCount } = await ingestDocumentText({ courseDocument: doc });
      doc.status = "ready";
      doc.chunkCount = chunkCount;
      doc.embedded = chunkCount > 0;
      await doc.save();
    } catch (embedError) {
      doc.status = "failed";
      doc.error = embedError.message;
      await doc.save();
      throw embedError;
    }

    const { text: _omit, ...docJson } = doc.toObject();
    return res.json({ success: true, document: docJson });
  } catch (error) {
    return handleAiError(res, error, "Failed to process document");
  }
};

// GET /api/rag/documents/:courseId
export const listDocuments = async (req, res) => {
  try {
    const { courseId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }
    const documents = await CourseDocument.find({ courseId })
      .select("title fileName fileType status error textLength chunkCount createdAt")
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, documents });
  } catch (error) {
    return handleAiError(res, error, "Failed to list documents");
  }
};

// DELETE /api/rag/documents/:documentId
export const deleteDocument = async (req, res) => {
  try {
    const { documentId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(documentId)) {
      return badRequest(res, "Invalid document ID format");
    }
    const doc = await CourseDocument.findById(documentId);
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }
    if (doc.educator !== req.auth()?.userId) {
      return res.status(403).json({
        success: false,
        message: "You can only delete your own documents",
      });
    }
    await deleteChunks({
      courseId: doc.courseId,
      sourceType: "document",
      documentId: doc._id,
      chunkCount: doc.chunkCount,
    });
    await Note.deleteOne({ key: `document:${doc._id}` });
    await doc.deleteOne();
    return res.json({ success: true, message: "Document deleted" });
  } catch (error) {
    return handleAiError(res, error, "Failed to delete document");
  }
};

// ---------------------------------------------------------------------------
// Notes (any signed-in user)
// ---------------------------------------------------------------------------

// POST /api/rag/notes/lecture  { courseId, lectureId, force? }
export const generateLectureNotes = async (req, res) => {
  try {
    const { courseId, lectureId, force } = req.body;
    if (!courseId || !lectureId) {
      return badRequest(res, "Missing required fields: courseId, lectureId");
    }
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }

    const key = `lecture:${courseId}:${lectureId}`;
    if (!force) {
      const cached = await Note.findOne({ key }).lean();
      if (cached) return res.json({ success: true, note: cached, cached: true });
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }

    // Make sure we have a transcript; auto-ingest from YouTube if missing.
    let transcription = await Transcription.findOne({ courseId, lectureId });
    if (!transcription?.content) {
      await ingestLectureVideo({ course, lectureId });
      transcription = await Transcription.findOne({ courseId, lectureId });
    }
    if (!transcription?.content) {
      return res.status(404).json({
        success: false,
        message: "No transcript available for this lecture yet.",
      });
    }

    const { contentMarkdown, model } = await generateNotesFromText({
      title: transcription.lectureTitle || "Lecture",
      sourceLabel: "video lecture transcript",
      text: transcription.content,
    });

    const note = await Note.findOneAndUpdate(
      { key },
      {
        key,
        courseId,
        sourceType: "lecture",
        lectureId,
        title: transcription.lectureTitle || "Lecture",
        contentMarkdown,
        model,
        wordCount: contentMarkdown.split(/\s+/).filter(Boolean).length,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json({ success: true, note, cached: false });
  } catch (error) {
    return handleAiError(res, error, "Failed to generate lecture notes");
  }
};

// POST /api/rag/notes/document  { documentId, force? }
export const generateDocumentNotes = async (req, res) => {
  try {
    const { documentId, force } = req.body;
    if (!documentId || !mongoose.Types.ObjectId.isValid(documentId)) {
      return badRequest(res, "Missing or invalid documentId");
    }

    const key = `document:${documentId}`;
    if (!force) {
      const cached = await Note.findOne({ key }).lean();
      if (cached) return res.json({ success: true, note: cached, cached: true });
    }

    const doc = await CourseDocument.findById(documentId).select("+text");
    if (!doc) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }
    if (!doc.text) {
      return res.status(400).json({
        success: false,
        message: "This document has no extracted text to generate notes from.",
      });
    }

    const { contentMarkdown, model } = await generateNotesFromText({
      title: doc.title,
      sourceLabel: `${doc.fileType.toUpperCase()} document`,
      text: doc.text,
    });

    const note = await Note.findOneAndUpdate(
      { key },
      {
        key,
        courseId: doc.courseId,
        sourceType: "document",
        documentId: doc._id,
        title: doc.title,
        contentMarkdown,
        model,
        wordCount: contentMarkdown.split(/\s+/).filter(Boolean).length,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json({ success: true, note, cached: false });
  } catch (error) {
    return handleAiError(res, error, "Failed to generate document notes");
  }
};

// GET /api/rag/notes/:courseId?lectureId=..&documentId=..
export const getNote = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { lectureId, documentId } = req.query;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }
    const key = documentId
      ? `document:${documentId}`
      : lectureId
      ? `lecture:${courseId}:${lectureId}`
      : null;
    if (!key) return badRequest(res, "Provide lectureId or documentId");
    const note = await Note.findOne({ key }).lean();
    return res.json({ success: true, exists: Boolean(note), note });
  } catch (error) {
    return handleAiError(res, error, "Failed to fetch note");
  }
};

// GET /api/rag/notes/:courseId/pdf?lectureId=..&documentId=..
// Streams a print-ready PDF of the cached Markdown note. The note must already
// have been generated (this endpoint does not trigger AI generation).
export const downloadNotePdf = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { lectureId, documentId } = req.query;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }
    const key = documentId
      ? `document:${documentId}`
      : lectureId
      ? `lecture:${courseId}:${lectureId}`
      : null;
    if (!key) return badRequest(res, "Provide lectureId or documentId");

    const note = await Note.findOne({ key }).lean();
    if (!note) {
      return res.status(404).json({
        success: false,
        message: "No notes found. Generate the notes first, then download.",
      });
    }

    const pdfBuffer = await markdownToPdfBuffer({
      title: note.title || "Study Notes",
      markdown: note.contentMarkdown,
      meta: {
        subtitle: `AI-generated study notes • ${note.wordCount || 0} words`,
        footer: `Generated by Integrals LMS${
          note.model ? ` • ${note.model}` : ""
        } • ${new Date().toLocaleDateString()}`,
      },
    });

    const safeName =
      (note.title || "notes").replace(/[^\w\s-]/g, "").trim() || "notes";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safeName}-notes.pdf"`
    );
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.send(pdfBuffer);
  } catch (error) {
    return handleAiError(res, error, "Failed to generate notes PDF");
  }
};
