import mongoose from "mongoose";

// One student's submission of an AI-generated test, including per-question
// AI grading feedback for short answers.
const answerSchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },
    selectedIndex: { type: Number }, // mcq
    textAnswer: { type: String }, // short
    score: { type: Number, default: 0 }, // 0..1 per question
    feedback: { type: String },
  },
  { _id: false }
);

const testAttemptSchema = new mongoose.Schema(
  {
    testId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Test",
      required: true,
    },
    userId: { type: String, required: true },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    lectureId: { type: String, required: true },
    answers: { type: [answerSchema], required: true },
    score: { type: Number, required: true }, // sum of per-question scores
    total: { type: Number, required: true }, // number of questions
    percent: { type: Number, required: true },
    gradingModel: { type: String },
  },
  { timestamps: true }
);

testAttemptSchema.index({ testId: 1, userId: 1, createdAt: -1 });

const TestAttempt = mongoose.model("TestAttempt", testAttemptSchema);

export default TestAttempt;
