import mongoose from "mongoose";

// A single embedded chunk of course content (video transcript or document).
// Used by the MongoDB vector-store backend; when Pinecone is configured the
// vectors live there instead and this collection is bypassed.
const ragChunkSchema = new mongoose.Schema(
  {
    chunkId: { type: String, required: true, unique: true },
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
    chunkIndex: { type: Number, required: true },
    text: { type: String, required: true },
    embedding: { type: [Number], required: true },
    embeddingModel: { type: String },
    title: { type: String },
    startTime: { type: Number }, // seconds into the video (lecture chunks)
    endTime: { type: Number },
  },
  { timestamps: true }
);

ragChunkSchema.index({ courseId: 1, sourceType: 1, lectureId: 1 });
ragChunkSchema.index({ documentId: 1 });

const RagChunk = mongoose.model("RagChunk", ragChunkSchema);

export default RagChunk;
