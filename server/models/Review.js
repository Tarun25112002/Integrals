import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    userId: { type: String, ref: "User", required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { timestamps: true }
);

// One review per user per course
reviewSchema.index({ courseId: 1, userId: 1 }, { unique: true });
reviewSchema.index({ createdAt: -1 });

const Review = mongoose.model("Review", reviewSchema);
export default Review;
