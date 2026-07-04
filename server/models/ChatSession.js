import mongoose from "mongoose";

// A single message inside a chat session. Assistant messages may carry RAG
// source citations and a per-message "liked" flag (student feedback).
const chatMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, required: true },
    // RAG citations attached to assistant answers
    sources: [
      {
        _id: false,
        type: { type: String },
        title: { type: String },
        startTime: { type: Number },
      },
    ],
    model: { type: String },
    liked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// One persistent chat session per user + course + lecture. The full message
// history array lives inline so a lecture's conversation loads in one read.
const chatSessionSchema = new mongoose.Schema(
  {
    userId: { type: String, ref: "User", required: true },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    lectureId: { type: String, required: true },
    title: { type: String, default: "Lecture" },
    messages: { type: [chatMessageSchema], default: [] },
  },
  { timestamps: true }
);

// Fast lookup / upsert of the active session for a user's lecture.
chatSessionSchema.index(
  { userId: 1, courseId: 1, lectureId: 1 },
  { unique: true }
);

const ChatSession = mongoose.model("ChatSession", chatSessionSchema);

export default ChatSession;
