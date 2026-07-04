import mongoose from "mongoose";

// AI-generated test for a lecture. Cached per lecture (not per user) so the
// question set is generated once and every student takes the same test.
const questionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["mcq", "short"], required: true },
    question: { type: String, required: true },
    // MCQ only
    options: { type: [String], default: undefined },
    correctIndex: { type: Number },
    // Short-answer only: the reference answer the AI grades against
    modelAnswer: { type: String },
    explanation: { type: String },
  },
  { _id: false }
);

const testSchema = new mongoose.Schema(
  {
    // "lecture:<courseId>:<lectureId>"
    key: { type: String, required: true, unique: true },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    lectureId: { type: String, required: true },
    title: { type: String, required: true },
    questions: { type: [questionSchema], required: true },
    model: { type: String },
  },
  { timestamps: true }
);

testSchema.index({ courseId: 1, lectureId: 1 });

const Test = mongoose.model("Test", testSchema);

export default Test;
