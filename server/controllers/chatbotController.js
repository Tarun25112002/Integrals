import mongoose from "mongoose";
import Transcription from "../models/Transcription.js";
import Course from "../models/Course.js";
import ChatSession from "../models/ChatSession.js";
import { retrieveContext, formatContext } from "../services/rag/retrieve.js";
import { generateText, ModelChainError } from "../services/rag/modelChain.js";
import {
  ingestManualTranscription,
  ingestLectureVideo,
} from "../services/rag/ingest.js";

// Lectures currently being auto-ingested (fire-and-forget), so concurrent
// questions don't kick off duplicate transcription jobs.
const ingestInFlight = new Set();

// When a student asks about a lecture that has no transcript yet, start
// ingesting it in the background so the next question has real context.
const autoIngestInBackground = (course, lectureId) => {
  const key = `${course._id}:${lectureId}`;
  if (ingestInFlight.has(key)) return;
  ingestInFlight.add(key);
  ingestLectureVideo({ course, lectureId })
    .then((r) =>
      console.log(
        `[chatbot] auto-ingested ${key}: ${r.chunkCount} chunks (${r.source})`
      )
    )
    .catch((err) =>
      console.warn(`[chatbot] auto-ingest failed for ${key}: ${err.message}`)
    )
    .finally(() => ingestInFlight.delete(key));
};

// Main: Ask a question about video/course content (RAG-powered).
// Retrieval pulls the most relevant chunks from the current lecture's
// transcript and the course's uploaded documents; generation runs through the
// Gemini -> Groq fallback chain with built-in throttling and backoff.
export const askQuestion = async (req, res) => {
  try {
    const { courseId, lectureId, question, conversationHistory } = req.body;

    if (!courseId || !lectureId || !question) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: courseId, lectureId, or question",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID format",
      });
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    // Find lecture details for context
    let lectureTitle = "General";
    let chapterTitle = "Course Content";
    const effectiveLectureId =
      lectureId && lectureId !== "default" ? lectureId : null;

    if (effectiveLectureId) {
      for (const chapter of course.courseContent || []) {
        const lecture = (chapter.chapterContent || []).find(
          (l) => l.lectureId === effectiveLectureId
        );
        if (lecture) {
          lectureTitle = lecture.lectureTitle || "Lecture";
          chapterTitle = chapter.chapterTitle || "Chapter";
          break;
        }
      }
    }

    // RAG retrieval: current lecture transcript + course documents
    const { hits, hasTranscript, usedVectorSearch } = await retrieveContext({
      courseId,
      lectureId: effectiveLectureId,
      question,
    });
    const { contextText, sources } = formatContext(hits);

    // No transcript yet for this lecture: answer from whatever we have now,
    // and transcribe the video in the background for future questions.
    const transcriptPreparing = Boolean(effectiveLectureId && !hasTranscript);
    if (transcriptPreparing) {
      autoIngestInBackground(course, effectiveLectureId);
    }

    console.log(
      `[chatbot] course=${course.courseTitle} lecture=${lectureTitle} hits=${hits.length} vector=${usedVectorSearch} preparing=${transcriptPreparing}`
    );

    // Build conversation context
    let conversationContext = "";
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      conversationContext = conversationHistory
        .slice(-6)
        .map((m) => `${m.role === "user" ? "Student" : "AI"}: ${m.content}`)
        .join("\n");
    }

    const system = `You are an AI tutor helping a student with an online course.
Answer STRICTLY based on the provided course material excerpts. If the answer
is not in the excerpts, say you don't have that information in the course
material and give only brief general guidance clearly labeled as such.`;

    const prompt = `COURSE INFORMATION:
- Course: ${course.courseTitle}
- Chapter: ${chapterTitle}
- Lecture: ${lectureTitle}
- Description: ${(course.courseDescription || "")
      .replace(/<[^>]*>/g, "")
      .slice(0, 500)}

${
  contextText
    ? `COURSE MATERIAL EXCERPTS (video transcript & documents):\n${contextText}\n`
    : "Note: No transcript or documents are available for this lecture. Say so if asked about specifics, and answer from the course context only."
}

${conversationContext ? `RECENT CONVERSATION:\n${conversationContext}\n` : ""}

STUDENT'S QUESTION: ${question}

INSTRUCTIONS:
- Ground your answer in the excerpts above; cite timestamps like [mm:ss] when they appear in the transcript excerpts
- Be helpful, clear, and educational
- Use bullet points for lists
- If asked for a summary, give 3-5 key points
- If asked for practice questions, create 3-5 relevant questions from the material
- Be honest if the material doesn't cover something

FORMAT:
- Respond in GitHub-flavored Markdown
- Use short headings (e.g., "## Summary", "## Key Concepts") when helpful
- Use fenced code blocks with a language tag for code
- Use tables when comparing items
- Do not include raw HTML

YOUR RESPONSE:`;

    const { text: answer, provider, model } = await generateText({
      prompt,
      system,
      temperature: 0.4,
      maxOutputTokens: 4096,
    });

    // Markdown-friendly cleanup
    let answerMarkdown = String(answer).replace(/\r\n/g, "\n");
    answerMarkdown = answerMarkdown.replace(/•\s*/g, "- ");
    answerMarkdown = answerMarkdown.replace(/\n{3,}/g, "\n\n").trim();

    // Persist the exchange to the user's chat session for this lecture. Kept
    // best-effort so a DB hiccup never blocks the AI answer from returning.
    let sessionId = null;
    let assistantMessageId = null;
    try {
      const userId = req.userId || req.auth()?.userId;
      if (userId) {
        const sessionLectureId = effectiveLectureId || "default";
        const session = await ChatSession.findOneAndUpdate(
          { userId, courseId, lectureId: sessionLectureId },
          {
            $setOnInsert: {
              userId,
              courseId,
              lectureId: sessionLectureId,
            },
            $set: { title: lectureTitle },
            $push: {
              messages: {
                $each: [
                  { role: "user", content: question },
                  {
                    role: "assistant",
                    content: answerMarkdown,
                    sources: Array.isArray(sources) ? sources : [],
                    model: `${provider}/${model}`,
                  },
                ],
              },
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        sessionId = session._id;
        assistantMessageId = session.messages[session.messages.length - 1]?._id;
      }
    } catch (persistError) {
      console.warn(`[chatbot] failed to persist session: ${persistError.message}`);
    }

    return res.json({
      success: true,
      answer,
      answerMarkdown,
      hasTranscription: hasTranscript,
      transcriptPreparing,
      sources,
      model: `${provider}/${model}`,
      sessionId,
      assistantMessageId,
    });
  } catch (error) {
    console.error("Chatbot error:", error.message);

    if (error instanceof ModelChainError || error.isModelChainError) {
      if (error.retryAfterSeconds) {
        res.set("Retry-After", String(error.retryAfterSeconds));
      }
      return res.status(429).json({
        success: false,
        message: error.retryAfterSeconds
          ? `AI is rate-limited. Please try again in ${error.retryAfterSeconds}s.`
          : "AI is rate-limited. Please try again shortly.",
        retryAfterSeconds: error.retryAfterSeconds || null,
        error: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to process your question. Please try again.",
      error: error.message,
    });
  }
};

// Store transcription for a lecture (manual educator flow). Also embeds the
// text into the vector store so it is retrievable semantically.
export const storeTranscription = async (req, res) => {
  try {
    const { courseId, lectureId, content, language } = req.body;

    if (!courseId || !lectureId || !content) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: courseId, lectureId, or content",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID format",
      });
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({
        success: false,
        message: "Course not found",
      });
    }

    let lectureTitle = "Lecture";
    for (const chapter of course.courseContent || []) {
      const lecture = (chapter.chapterContent || []).find(
        (l) => l.lectureId === lectureId
      );
      if (lecture) {
        lectureTitle = lecture.lectureTitle || "Lecture";
        break;
      }
    }

    // Embed into the vector store (falls back gracefully if unavailable)
    let embeddedChunkCount = 0;
    try {
      embeddedChunkCount = await ingestManualTranscription({
        courseId,
        lectureId,
        lectureTitle,
        content,
      });
    } catch (embedError) {
      console.warn(
        `[chatbot] embedding manual transcription failed: ${embedError.message}`
      );
    }

    const transcription = await Transcription.findOneAndUpdate(
      { courseId, lectureId },
      {
        courseId,
        lectureId,
        lectureTitle,
        content,
        language: language || "en",
        source: "manual",
        embeddedChunkCount,
      },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: "Transcription saved successfully",
      transcription,
    });
  } catch (error) {
    console.error("Store transcription error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to store transcription",
      error: error.message,
    });
  }
};

// Get transcription for a lecture
export const getTranscription = async (req, res) => {
  try {
    const { courseId, lectureId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid course ID format",
      });
    }

    const transcription = await Transcription.findOne({ courseId, lectureId });

    res.json({
      success: true,
      exists: !!transcription,
      transcription: transcription || null,
    });
  } catch (error) {
    console.error("Get transcription error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to get transcription",
      error: error.message,
    });
  }
};

// ---------------------------------------------------------------------------
// Chat session persistence (history + per-message likes)
// ---------------------------------------------------------------------------

// GET /api/chatbot/session/:courseId/:lectureId — the signed-in user's saved
// conversation for a lecture (empty array if none yet).
export const getSession = async (req, res) => {
  try {
    const { courseId, lectureId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid course ID format" });
    }
    const session = await ChatSession.findOne({
      userId: req.userId,
      courseId,
      lectureId: lectureId || "default",
    }).lean();

    return res.json({
      success: true,
      sessionId: session?._id || null,
      messages: session?.messages || [],
    });
  } catch (error) {
    console.error("Get chat session error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Failed to load chat history" });
  }
};

// POST /api/chatbot/session/like  { sessionId, messageId, liked }
// Toggles a student "like" on a specific assistant message.
export const likeMessage = async (req, res) => {
  try {
    const { sessionId, messageId, liked } = req.body;
    if (
      !mongoose.Types.ObjectId.isValid(sessionId) ||
      !mongoose.Types.ObjectId.isValid(messageId)
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid session or message ID" });
    }
    const result = await ChatSession.updateOne(
      { _id: sessionId, userId: req.userId, "messages._id": messageId },
      { $set: { "messages.$.liked": Boolean(liked) } }
    );
    if (result.matchedCount === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Message not found" });
    }
    return res.json({ success: true, liked: Boolean(liked) });
  } catch (error) {
    console.error("Like message error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Failed to update like" });
  }
};

// DELETE /api/chatbot/session/:courseId/:lectureId — clear a lecture's history
// (backs the "Reset" action in the chat panel).
export const clearSession = async (req, res) => {
  try {
    const { courseId, lectureId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid course ID format" });
    }
    await ChatSession.deleteOne({
      userId: req.userId,
      courseId,
      lectureId: lectureId || "default",
    });
    return res.json({ success: true, message: "Chat history cleared" });
  } catch (error) {
    console.error("Clear chat session error:", error.message);
    return res
      .status(500)
      .json({ success: false, message: "Failed to clear chat history" });
  }
};
