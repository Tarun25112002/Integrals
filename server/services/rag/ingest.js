// Ingestion pipeline: transcript/document text -> chunks -> embeddings -> vector store.

import Transcription from "../../models/Transcription.js";
import { chunkText, chunkSegments } from "./chunker.js";
import { embedTexts, embeddingsAvailable, getEmbeddingModelName } from "./embeddings.js";
import { fetchYouTubeTranscript } from "./youtubeTranscript.js";
import { upsertChunks, deleteChunks, buildChunkId } from "./vectorStore.js";

// Shared: embed chunk texts and store them, replacing any previous chunks
// for the same source. Returns the number of chunks stored (0 if embeddings
// are unavailable — retrieval then falls back to keyword search).
export const embedAndStore = async ({
  courseId,
  sourceType,
  lectureId = null,
  documentId = null,
  title,
  chunks, // [{ text, startTime?, endTime? }]
  previousChunkCount = 0,
}) => {
  if (!embeddingsAvailable()) {
    console.warn("[rag] embeddings unavailable (no GEMINI_API_KEY); skipping vector storage");
    return 0;
  }
  if (!chunks.length) return 0;

  const vectors = await embedTexts(chunks.map((c) => c.text));

  await deleteChunks({
    courseId,
    sourceType,
    lectureId,
    documentId,
    chunkCount: Math.max(previousChunkCount, chunks.length),
  });

  const records = chunks.map((chunk, chunkIndex) => ({
    chunkId: buildChunkId({ sourceType, courseId, lectureId, documentId, chunkIndex }),
    courseId,
    sourceType,
    ...(lectureId ? { lectureId } : {}),
    ...(documentId ? { documentId } : {}),
    chunkIndex,
    text: chunk.text,
    embedding: vectors[chunkIndex],
    embeddingModel: getEmbeddingModelName(),
    title,
    ...(Number.isFinite(chunk.startTime) ? { startTime: chunk.startTime } : {}),
    ...(Number.isFinite(chunk.endTime) ? { endTime: chunk.endTime } : {}),
  }));

  await upsertChunks(records);
  return records.length;
};

const findLecture = (course, lectureId) => {
  for (const chapter of course.courseContent || []) {
    const lecture = (chapter.chapterContent || []).find(
      (l) => l.lectureId === lectureId
    );
    if (lecture) return { lecture, chapterTitle: chapter.chapterTitle };
  }
  return null;
};

// Fetch + transcribe + embed one lecture's YouTube video.
export const ingestLectureVideo = async ({ course, lectureId, force = false }) => {
  const found = findLecture(course, lectureId);
  if (!found) throw new Error("Lecture not found in this course");
  const { lecture, chapterTitle } = found;

  const existing = await Transcription.findOne({ courseId: course._id, lectureId });
  if (existing && existing.embeddedChunkCount > 0 && !force) {
    return {
      status: "exists",
      source: existing.source,
      chunkCount: existing.embeddedChunkCount,
      wordCount: existing.wordCount,
    };
  }

  const transcript = await fetchYouTubeTranscript(lecture.lectureUrl);

  const chunks = transcript.segments
    ? chunkSegments(transcript.segments)
    : chunkText(transcript.text).map((text) => ({ text }));

  const chunkCount = await embedAndStore({
    courseId: course._id,
    sourceType: "lecture",
    lectureId,
    title: lecture.lectureTitle,
    chunks,
    previousChunkCount: existing?.embeddedChunkCount || 0,
  });

  await Transcription.findOneAndUpdate(
    { courseId: course._id, lectureId },
    {
      courseId: course._id,
      lectureId,
      lectureTitle: lecture.lectureTitle || "Lecture",
      content: transcript.text,
      language: "en",
      source: transcript.source,
      embeddedChunkCount: chunkCount,
      wordCount: transcript.text.split(/\s+/).filter(Boolean).length,
      chunks: (transcript.segments || []).slice(0, 2000).map((s) => ({
        text: s.text,
        startTime: Math.floor(s.startMs / 1000),
        endTime: Math.ceil(s.endMs / 1000),
      })),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  return {
    status: "ready",
    source: transcript.source,
    chunkCount,
    wordCount: transcript.text.split(/\s+/).filter(Boolean).length,
    chapterTitle,
  };
};

// Embed a manually pasted transcription (used by the existing educator flow).
export const ingestManualTranscription = async ({
  courseId,
  lectureId,
  lectureTitle,
  content,
}) => {
  const chunks = chunkText(content).map((text) => ({ text }));
  const existing = await Transcription.findOne({ courseId, lectureId })
    .select("embeddedChunkCount")
    .lean();
  const chunkCount = await embedAndStore({
    courseId,
    sourceType: "lecture",
    lectureId,
    title: lectureTitle,
    chunks,
    previousChunkCount: existing?.embeddedChunkCount || 0,
  });
  return chunkCount;
};

// Chunk + embed an already-parsed document (text stored on the CourseDocument).
export const ingestDocumentText = async ({ courseDocument }) => {
  const chunks = chunkText(courseDocument.text).map((text) => ({ text }));
  const chunkCount = await embedAndStore({
    courseId: courseDocument.courseId,
    sourceType: "document",
    documentId: courseDocument._id,
    title: courseDocument.title,
    chunks,
    previousChunkCount: courseDocument.chunkCount || 0,
  });
  return { chunkCount, totalChunks: chunks.length };
};
