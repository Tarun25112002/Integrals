import mongoose from "mongoose";
import Course from "../models/Course.js";
import Transcription from "../models/Transcription.js";
import CourseDocument from "../models/CourseDocument.js";
import Test from "../models/Test.js";
import TestAttempt from "../models/TestAttempt.js";
import { ingestLectureVideo } from "../services/rag/ingest.js";
import { generateText, ModelChainError } from "../services/rag/modelChain.js";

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
  console.error(`[test] ${fallbackMessage}:`, error);
  return res.status(500).json({
    success: false,
    message: fallbackMessage,
    error: error.message,
  });
};

// Strip what the student must not see before the test is graded.
const sanitizeTest = (test) => ({
  _id: test._id,
  courseId: test.courseId,
  lectureId: test.lectureId,
  title: test.title,
  model: test.model,
  createdAt: test.createdAt,
  questions: test.questions.map((q, index) => ({
    index,
    type: q.type,
    question: q.question,
    ...(q.type === "mcq" ? { options: q.options } : {}),
  })),
});

// Model responses often wrap JSON in fences or prose; extract the outermost
// JSON object/array before parsing.
const parseModelJson = (raw) => {
  let text = String(raw).trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  const start = text.search(/[[{]/);
  if (start > 0) text = text.slice(start);
  const lastBrace = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (lastBrace !== -1) text = text.slice(0, lastBrace + 1);
  return JSON.parse(text);
};

const findLectureTitle = (course, lectureId) => {
  for (const chapter of course.courseContent || []) {
    const lecture = (chapter.chapterContent || []).find(
      (l) => l.lectureId === lectureId
    );
    if (lecture) return lecture.lectureTitle || "Lecture";
  }
  return "Lecture";
};

// Source material for question generation: the lecture transcript
// (auto-ingested if missing) plus any ready course documents as backup.
const getSourceText = async (course, lectureId) => {
  let transcription = await Transcription.findOne({
    courseId: course._id,
    lectureId,
  });
  if (!transcription?.content) {
    await ingestLectureVideo({ course, lectureId });
    transcription = await Transcription.findOne({
      courseId: course._id,
      lectureId,
    });
  }
  if (transcription?.content) return transcription.content;

  const docs = await CourseDocument.find({
    courseId: course._id,
    status: "ready",
  })
    .select("+text")
    .lean();
  const docText = docs.map((d) => d.text).filter(Boolean).join("\n\n");
  return docText || null;
};

const TEST_SYSTEM = `You are an expert educator writing an assessment for students.
Create questions STRICTLY from the provided course material. Never invent
facts that are not in the material. Respond with ONLY valid JSON.`;

const testPrompt = ({ title, text }) => `Create a test for the lecture "${title}" from the source material below.

Return ONLY a JSON object with this exact shape (no markdown, no commentary):
{
  "questions": [
    {
      "type": "mcq",
      "question": "…",
      "options": ["…", "…", "…", "…"],
      "correctIndex": 0,
      "explanation": "one sentence explaining why the correct option is right"
    },
    {
      "type": "short",
      "question": "…",
      "modelAnswer": "the ideal 1-3 sentence answer",
      "explanation": "what a good answer must mention"
    }
  ]
}

REQUIREMENTS:
- Exactly 8 "mcq" questions followed by 2 "short" questions (10 total).
- Every MCQ has exactly 4 plausible options and one correct answer.
- Cover the material broadly: concepts, definitions, examples, and applications.
- Mix difficulty: ~3 easy recall, ~4 medium understanding, ~3 hard application.
- Questions must be answerable from the source material alone.

SOURCE MATERIAL:
"""
${text}
"""`;

const validQuestion = (q) => {
  if (!q || typeof q.question !== "string" || !q.question.trim()) return false;
  if (q.type === "mcq") {
    return (
      Array.isArray(q.options) &&
      q.options.length === 4 &&
      q.options.every((o) => typeof o === "string" && o.trim()) &&
      Number.isInteger(q.correctIndex) &&
      q.correctIndex >= 0 &&
      q.correctIndex <= 3
    );
  }
  if (q.type === "short") {
    return typeof q.modelAnswer === "string" && q.modelAnswer.trim();
  }
  return false;
};

// POST /api/test/generate  { courseId, lectureId, force? }
export const generateTest = async (req, res) => {
  try {
    const { courseId, lectureId, force } = req.body;
    if (!courseId || !lectureId) {
      return badRequest(res, "Missing required fields: courseId, lectureId");
    }
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }
    if (lectureId === "default") {
      return badRequest(res, "Open a lecture first, then generate its test.");
    }

    const key = `lecture:${courseId}:${lectureId}`;
    if (!force) {
      const cached = await Test.findOne({ key });
      if (cached) {
        return res.json({ success: true, test: sanitizeTest(cached), cached: true });
      }
    }

    const course = await Course.findById(courseId);
    if (!course) {
      return res.status(404).json({ success: false, message: "Course not found" });
    }

    const sourceText = await getSourceText(course, lectureId);
    if (!sourceText || sourceText.trim().length < 200) {
      return res.status(404).json({
        success: false,
        message:
          "Not enough course material to build a test from yet. Generate notes or ask the AI tutor first so the lecture gets transcribed.",
      });
    }

    const title = findLectureTitle(course, lectureId);

    // One retry with a stricter reminder if the model returns broken JSON.
    let questions = null;
    let usedModel = null;
    for (let attempt = 0; attempt < 2 && !questions; attempt++) {
      const { text, provider, model } = await generateText({
        system: TEST_SYSTEM,
        prompt:
          testPrompt({ title, text: sourceText.slice(0, 50_000) }) +
          (attempt > 0 ? "\n\nIMPORTANT: Your previous response was not valid JSON. Return ONLY the JSON object." : ""),
        temperature: 0.4,
        maxOutputTokens: 8192,
      });
      usedModel = `${provider}/${model}`;
      try {
        const parsed = parseModelJson(text);
        const list = Array.isArray(parsed) ? parsed : parsed.questions;
        const valid = (list || []).filter(validQuestion);
        if (valid.length >= 5) questions = valid.slice(0, 10);
      } catch {
        // fall through to retry
      }
    }
    if (!questions) {
      return res.status(502).json({
        success: false,
        message: "The AI could not produce a valid test. Please try again.",
      });
    }

    const test = await Test.findOneAndUpdate(
      { key },
      { key, courseId, lectureId, title, questions, model: usedModel },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return res.json({ success: true, test: sanitizeTest(test), cached: false });
  } catch (error) {
    return handleAiError(res, error, "Failed to generate test");
  }
};

// GET /api/test/:courseId?lectureId=...  — cached test (questions only) plus
// the requesting student's attempt summary.
export const getTest = async (req, res) => {
  try {
    const { courseId } = req.params;
    const { lectureId } = req.query;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return badRequest(res, "Invalid course ID format");
    }
    if (!lectureId) return badRequest(res, "Provide lectureId");

    const test = await Test.findOne({ key: `lecture:${courseId}:${lectureId}` });
    if (!test) return res.json({ success: true, exists: false, test: null });

    const attempts = await TestAttempt.find({
      testId: test._id,
      userId: req.userId,
    })
      .select("score total percent createdAt")
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    return res.json({
      success: true,
      exists: true,
      test: sanitizeTest(test),
      attempts,
    });
  } catch (error) {
    return handleAiError(res, error, "Failed to fetch test");
  }
};

const GRADER_SYSTEM = `You are a fair, encouraging teacher grading short-answer
responses. Grade ONLY against the reference answer and material provided.
Respond with ONLY valid JSON.`;

const gradingPrompt = (items) => `Grade these student answers.

For each item give:
- "score": 1 (correct / covers the key idea), 0.5 (partially correct), or 0 (incorrect or empty)
- "feedback": 1-2 sentences, addressed to the student, explaining the grade and the key point they hit or missed.

Return ONLY a JSON array like:
[{ "index": 0, "score": 1, "feedback": "…" }]

ITEMS:
${JSON.stringify(items, null, 2)}`;

// Fallback when the AI grader is unavailable: keyword overlap with the
// reference answer, so a submission never fails outright.
const keywordGrade = (textAnswer, modelAnswer) => {
  const tokens = (s) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 3)
    );
  const answer = tokens(textAnswer);
  const reference = [...tokens(modelAnswer)];
  if (!reference.length) return 0;
  const overlap = reference.filter((t) => answer.has(t)).length / reference.length;
  return overlap >= 0.5 ? 1 : overlap >= 0.25 ? 0.5 : 0;
};

// POST /api/test/submit  { testId, answers: [{questionIndex, selectedIndex?, textAnswer?}] }
export const submitTest = async (req, res) => {
  try {
    const { testId, answers } = req.body;
    if (!mongoose.Types.ObjectId.isValid(testId)) {
      return badRequest(res, "Invalid test ID");
    }
    if (!Array.isArray(answers)) {
      return badRequest(res, "Provide an answers array");
    }

    const test = await Test.findById(testId);
    if (!test) {
      return res.status(404).json({ success: false, message: "Test not found" });
    }

    const byIndex = new Map(
      answers
        .filter((a) => Number.isInteger(a?.questionIndex))
        .map((a) => [a.questionIndex, a])
    );

    // Grade MCQs locally
    const graded = test.questions.map((q, index) => {
      const given = byIndex.get(index) || {};
      if (q.type === "mcq") {
        const correct = given.selectedIndex === q.correctIndex;
        return {
          questionIndex: index,
          selectedIndex: Number.isInteger(given.selectedIndex)
            ? given.selectedIndex
            : null,
          score: correct ? 1 : 0,
          feedback: correct
            ? "Correct!"
            : `The correct answer is "${q.options[q.correctIndex]}". ${q.explanation || ""}`.trim(),
        };
      }
      return {
        questionIndex: index,
        textAnswer: String(given.textAnswer || "").slice(0, 2000),
        score: 0,
        feedback: "",
      };
    });

    // Grade short answers with the AI (single call for all of them)
    const shortItems = test.questions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => q.type === "short");
    let gradingModel = null;

    if (shortItems.length) {
      const items = shortItems.map(({ q, index }) => ({
        index,
        question: q.question,
        referenceAnswer: q.modelAnswer,
        studentAnswer: graded[index].textAnswer || "(no answer given)",
      }));
      try {
        const { text, provider, model } = await generateText({
          system: GRADER_SYSTEM,
          prompt: gradingPrompt(items),
          temperature: 0.2,
          maxOutputTokens: 2048,
        });
        gradingModel = `${provider}/${model}`;
        const results = parseModelJson(text);
        for (const r of Array.isArray(results) ? results : []) {
          const g = graded[r.index];
          if (g && test.questions[r.index]?.type === "short") {
            g.score = [0, 0.5, 1].includes(r.score) ? r.score : 0;
            g.feedback = String(r.feedback || "").slice(0, 600);
          }
        }
      } catch (gradeError) {
        console.warn(`[test] AI grading failed (${gradeError.message}); using keyword fallback`);
        for (const { q, index } of shortItems) {
          graded[index].score = graded[index].textAnswer
            ? keywordGrade(graded[index].textAnswer, q.modelAnswer)
            : 0;
          graded[index].feedback =
            "Auto-graded by keyword match (AI grader unavailable). Compare your answer with the reference answer.";
        }
      }
    }

    const score = graded.reduce((acc, g) => acc + g.score, 0);
    const total = test.questions.length;
    const percent = Math.round((score / total) * 100);

    const attempt = await TestAttempt.create({
      testId: test._id,
      userId: req.userId,
      courseId: test.courseId,
      lectureId: test.lectureId,
      answers: graded,
      score,
      total,
      percent,
      gradingModel,
    });

    // Full review: student's answers alongside the correct ones
    const review = test.questions.map((q, index) => ({
      index,
      type: q.type,
      question: q.question,
      ...(q.type === "mcq"
        ? {
            options: q.options,
            correctIndex: q.correctIndex,
            selectedIndex: graded[index].selectedIndex,
          }
        : {
            modelAnswer: q.modelAnswer,
            textAnswer: graded[index].textAnswer,
          }),
      explanation: q.explanation || "",
      score: graded[index].score,
      feedback: graded[index].feedback,
    }));

    return res.json({
      success: true,
      attemptId: attempt._id,
      score,
      total,
      percent,
      review,
    });
  } catch (error) {
    return handleAiError(res, error, "Failed to grade test");
  }
};
