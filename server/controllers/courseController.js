import mongoose from "mongoose";
import Course from "../models/Course.js";
import Review from "../models/Review.js";

export const getAllCourse = async (req, res) => {
  try {
    const courses = await Course.find({ isPublished: true })
      .select("-courseContent -enrolledStudents")
      .populate({
        path: "educator",
        select: "name imageUrl",
      })
      .lean();

    res.json({ success: true, courses });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

// Latest written reviews for one course (public).
export const getCourseReviews = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid course" });
    }
    const reviews = await Review.find({ courseId: id })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate("userId", "name imageUrl")
      .lean();

    res.json({
      success: true,
      reviews: reviews.map((r) => ({
        _id: r._id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        user: r.userId
          ? { name: r.userId.name, imageUrl: r.userId.imageUrl }
          : { name: "Learner", imageUrl: "" },
      })),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not load reviews" });
  }
};

// Recent high-signal written reviews across all courses - powers the
// homepage testimonials section with real learner feedback.
export const getTestimonials = async (_req, res) => {
  try {
    const reviews = await Review.find({
      comment: { $exists: true, $ne: "" },
      rating: { $gte: 4 },
    })
      .sort({ createdAt: -1 })
      .limit(6)
      .populate("userId", "name imageUrl")
      .populate("courseId", "courseTitle")
      .lean();

    res.json({
      success: true,
      testimonials: reviews
        .filter((r) => r.userId)
        .map((r) => ({
          _id: r._id,
          rating: r.rating,
          feedback: r.comment,
          name: r.userId.name,
          image: r.userId.imageUrl,
          courseTitle: r.courseId?.courseTitle || "",
          createdAt: r.createdAt,
        })),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not load testimonials" });
  }
};

export const getCourseId = async (req, res) => {
  const { id } = req.params;

  try {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid course" });
    }
    const courseData = await Course.findById(id).populate({
      path: "educator",
      select: "name imageUrl",
    });

    if (!courseData) {
      return res.json({ success: false, message: "Course not found" });
    }

    // Only hide non-preview lecture URLs when the requester is not enrolled and not the educator
    const userId = req.auth?.()?.userId;
    const isEducatorViewing =
      (typeof courseData.educator === "object" &&
        courseData.educator?._id?.toString() === userId) ||
      (typeof courseData.educator === "string" &&
        courseData.educator === userId);
    const isEnrolled =
      Array.isArray(courseData.enrolledStudents) &&
      courseData.enrolledStudents.map((x) => x.toString()).includes(userId);

    if (
      !isEducatorViewing &&
      !isEnrolled &&
      Array.isArray(courseData.courseContent)
    ) {
      courseData.courseContent.forEach((chapter) => {
        chapter.chapterContent.forEach((lecture) => {
          if (!lecture.isPreviewFree) {
            lecture.lectureUrl = "";
          }
        });
      });
    }

    res.json({ success: true, courseData });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};
