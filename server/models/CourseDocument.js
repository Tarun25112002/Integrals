import mongoose from "mongoose";

// A PDF/DOC/DOCX/TXT file uploaded by an educator as course material.
// The extracted text is kept so chunks and notes can be regenerated without
// re-uploading the file.
const courseDocumentSchema = new mongoose.Schema(
  {
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    educator: { type: String, ref: "User", required: true },
    title: { type: String, required: true },
    fileName: { type: String, required: true },
    fileType: { type: String, required: true }, // pdf | docx | doc | txt
    status: {
      type: String,
      enum: ["processing", "ready", "failed"],
      default: "processing",
    },
    error: { type: String },
    text: { type: String, select: false },
    textLength: { type: Number, default: 0 },
    chunkCount: { type: Number, default: 0 },
    embedded: { type: Boolean, default: false },
  },
  { timestamps: true }
);

courseDocumentSchema.index({ courseId: 1 });

const CourseDocument = mongoose.model("CourseDocument", courseDocumentSchema);

export default CourseDocument;
