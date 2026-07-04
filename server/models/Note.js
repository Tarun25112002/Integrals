import mongoose from "mongoose";

// Cached AI-generated study notes for a lecture transcript or a document.
// Notes are cached per source (not per user) to conserve free-tier quota.
const noteSchema = new mongoose.Schema(
  {
    // "lecture:<courseId>:<lectureId>" or "document:<documentId>"
    key: { type: String, required: true, unique: true },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    sourceType: {
      type: String,
      enum: ["lecture", "document"],
      required: true,
    },
    lectureId: { type: String },
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: "CourseDocument" },
    title: { type: String, required: true },
    contentMarkdown: { type: String, required: true },
    model: { type: String },
    wordCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

noteSchema.index({ courseId: 1, sourceType: 1 });

noteSchema.pre("save", function (next) {
  if (this.contentMarkdown) {
    this.wordCount = this.contentMarkdown.split(/\s+/).filter(Boolean).length;
  }
  next();
});

const Note = mongoose.model("Note", noteSchema);

export default Note;
