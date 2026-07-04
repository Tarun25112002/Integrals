// imports
import mongoose from "mongoose";
import User from "../models/User.js";
import Course from "../models/Course.js";
import Purchase from "../models/Purchase.js";
import Stripe from "stripe";
import CourseProgress from "../models/CourseProgress.js";
import Review from "../models/Review.js";

// Singleton Stripe instance
const stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY);
export const getUserData = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const user = await User.findById(userId);
    if (!user) {
      return res.json({ success: false, message: "User not found" });
    }
    res.json({ success: true, data: user });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const userEnrolledCourses = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const user = await User.findById(userId).populate({
      path: "enrolledCourses",
      populate: { path: "educator", select: "name imageUrl" },
    });
    if (!user) {
      return res.json({ success: false, message: "User not found" });
    }
    res.json({ success: true, enrolledCourses: user.enrolledCourses });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const purchaseCourse = async (req, res) => {
  try {
    const { courseId } = req.body;
    const { origin } = req.headers;
    const userId = req.auth().userId;
    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: "Invalid course" });
    }
    const userData = await User.findById(userId);
    const courseData = await Course.findById(courseId);
    if (!userData || !courseData) {
      return res.json({ success: false, message: "Data not found" });
    }
    if (userData.enrolledCourses.some((c) => c.toString() === courseId)) {
      return res.json({
        success: false,
        message: "You are already enrolled in this course",
      });
    }

    const finalAmount = Number(
      (
        courseData.coursePrice -
        (courseData.discount * courseData.coursePrice) / 100
      ).toFixed(2),
    );

    // Free tier: no payment intent. Enroll the student immediately and record a
    // completed ₹0 purchase so revenue/enrollment aggregates stay consistent.
    if (courseData.isFree || finalAmount <= 0) {
      await Purchase.create({
        courseId: courseData._id,
        userId,
        amount: 0,
        status: "completed",
      });

      if (!courseData.enrolledStudents.some((s) => s.toString() === userId)) {
        courseData.enrolledStudents.push(userId);
        await courseData.save();
      }
      if (
        !userData.enrolledCourses.some((c) => c.toString() === courseId)
      ) {
        userData.enrolledCourses.push(courseData._id);
        await userData.save();
      }

      const frontendUrl = origin || process.env.FRONTEND_URL || "";
      return res.json({
        success: true,
        free: true,
        message: "Enrolled successfully",
        url: `${frontendUrl}/my-enrollments`,
      });
    }

    const newPurchase = await Purchase.create({
      courseId: courseData._id,
      userId,
      amount: finalAmount,
    });

    const currency = (process.env.CURRENCY || "USD").toLowerCase();

    const line_items = [
      {
        price_data: {
          currency,
          product_data: { name: courseData.courseTitle },
          unit_amount: Math.round(finalAmount * 100),
        },
        quantity: 1,
      },
    ];

    const frontendUrl = origin || process.env.FRONTEND_URL;
    const session = await stripeInstance.checkout.sessions.create({
      success_url: `${frontendUrl}/loading/my-enrollments?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl || origin || ""}/`,
      line_items,
      mode: "payment",
      customer_email: userData.email,
      metadata: { purchaseId: newPurchase._id.toString() },
    });

    res.json({ success: true, url: session.url });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const updateUserCourseProgress = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const { courseId, lectureId } = req.body;

    if (!courseId || !lectureId) {
      return res.json({
        success: false,
        message: "Missing courseId or lectureId",
      });
    }

    let progressData = await CourseProgress.findOne({ userId, courseId });

    if (!progressData) {
      progressData = await CourseProgress.create({
        userId,
        courseId,
        lecturesCompleted: [lectureId],
        completed: false,
      });
    } else {
      if (progressData.lecturesCompleted.includes(lectureId)) {
        return res.json({
          success: true,
          message: "Lecture already completed",
        });
      }
      progressData.lecturesCompleted.push(lectureId);
      await progressData.save();
    }

    // Optionally mark completed if all lectures are done
    const course = await Course.findById(courseId);
    let totalLectures = 0;
    if (course?.courseContent?.length) {
      totalLectures = course.courseContent.reduce(
        (sum, chapter) => sum + (chapter?.chapterContent?.length || 0),
        0,
      );
    }
    if (
      totalLectures > 0 &&
      progressData.lecturesCompleted.length >= totalLectures
    ) {
      progressData.completed = true;
      await progressData.save();
    }

    res.json({ success: true, message: "Progress updated successfully" });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const getUserCourseProgress = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const { courseId } = req.body;

    if (!courseId) {
      return res.json({ success: false, message: "Missing courseId" });
    }

    const progressData = await CourseProgress.findOne({ userId, courseId });
    res.json({
      success: true,
      data: progressData || { lecturesCompleted: [], completed: false },
    });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const getUserAllCourseProgress = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const user = await User.findById(userId);
    if (!user || !user.enrolledCourses.length) {
      return res.json({ success: true, data: [] });
    }

    const [progressDocs, courses] = await Promise.all([
      CourseProgress.find({
        userId,
        courseId: { $in: user.enrolledCourses },
      }).lean(),
      Course.find({ _id: { $in: user.enrolledCourses } })
        .select("courseContent")
        .lean(),
    ]);

    const progressMap = {};
    for (const p of progressDocs) {
      progressMap[p.courseId.toString()] = p.lecturesCompleted.length;
    }

    const result = user.enrolledCourses.map((cid) => {
      const course = courses.find((c) => c._id.toString() === cid.toString());
      let totalLectures = 0;
      if (course?.courseContent) {
        totalLectures = course.courseContent.reduce(
          (sum, ch) => sum + (ch?.chapterContent?.length || 0),
          0,
        );
      }
      return {
        courseId: cid,
        lectureCompleted: progressMap[cid.toString()] || 0,
        totalLectures,
      };
    });

    res.json({ success: true, data: result });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};
// Adds/updates a rating with an optional written review. The review lives in
// the Review collection; the numeric rating is mirrored onto
// course.courseRatings so catalog cards can show averages without a join.
export const addUserRating = async (req, res) => {
  const userId = req.auth().userId;
  const { courseId, rating, review } = req.body;
  const numericRating = Number(rating);
  if (
    !courseId ||
    !mongoose.Types.ObjectId.isValid(courseId) ||
    !Number.isInteger(numericRating) ||
    numericRating < 1 ||
    numericRating > 5
  ) {
    return res
      .status(400)
      .json({ success: false, message: "Invalid data provided" });
  }
  const comment =
    typeof review === "string" ? review.trim().slice(0, 1000) : "";
  try {
    const course = await Course.findById(courseId);
    if (!course) {
      return res.json({ success: false, message: "Course not found" });
    }
    const user = await User.findById(userId);
    if (!user || !user.enrolledCourses.some((c) => c.toString() === courseId)) {
      return res.json({
        success: false,
        message: "Only enrolled students can rate this course",
      });
    }

    await Review.findOneAndUpdate(
      { courseId, userId },
      { rating: numericRating, ...(comment !== "" && { comment }) },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    const existingRatingIndex = course.courseRatings.findIndex(
      (r) => r.userId === userId,
    );
    if (existingRatingIndex > -1) {
      course.courseRatings[existingRatingIndex].rating = numericRating;
    } else {
      course.courseRatings.push({ userId, rating: numericRating });
    }
    await course.save();
    res.json({ success: true, message: "Thanks for your feedback!" });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

// Aggregated learning stats for the signed-in student.
export const getUserStats = async (req, res) => {
  try {
    const userId = req.auth().userId;
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const enrolledIds = user.enrolledCourses || [];
    const [progressDocs, courses, reviewsGiven] = await Promise.all([
      CourseProgress.find({ userId }).lean(),
      Course.find({ _id: { $in: enrolledIds } })
        .select("courseContent courseTitle")
        .lean(),
      Review.countDocuments({ userId }),
    ]);

    // Duration lookup per lecture so watch time reflects real lecture lengths
    const lectureDurations = new Map();
    const lecturesPerCourse = new Map();
    for (const course of courses) {
      let count = 0;
      for (const chapter of course.courseContent || []) {
        for (const lecture of chapter.chapterContent || []) {
          lectureDurations.set(
            `${course._id}:${lecture.lectureId}`,
            lecture.lectureDuration || 0,
          );
          count++;
        }
      }
      lecturesPerCourse.set(course._id.toString(), count);
    }

    let lecturesCompleted = 0;
    let watchMinutes = 0;
    let completedCourses = 0;
    let inProgressCourses = 0;
    const lastActivityDates = [];

    for (const progress of progressDocs) {
      const completedList = progress.lecturesCompleted || [];
      lecturesCompleted += completedList.length;
      for (const lectureId of completedList) {
        watchMinutes += lectureDurations.get(`${progress.courseId}:${lectureId}`) || 0;
      }
      const total = lecturesPerCourse.get(progress.courseId.toString()) || 0;
      if (total > 0 && completedList.length >= total) {
        completedCourses++;
      } else if (completedList.length > 0) {
        inProgressCourses++;
      }
      if (progress.updatedAt) lastActivityDates.push(progress.updatedAt);
    }

    const lastActivity = lastActivityDates.length
      ? new Date(Math.max(...lastActivityDates.map((d) => new Date(d).getTime())))
      : null;

    res.json({
      success: true,
      stats: {
        enrolledCourses: enrolledIds.length,
        completedCourses,
        inProgressCourses,
        lecturesCompleted,
        watchMinutes: Math.round(watchMinutes),
        reviewsGiven,
        lastActivity,
        memberSince: user.createdAt,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not load stats" });
  }
};

export const verifyStripePayment = async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) {
      return res
        .status(400)
        .json({ success: false, message: "Missing session_id" });
    }

    const session = await stripeInstance.checkout.sessions.retrieve(session_id);

    if (!session) {
      return res
        .status(404)
        .json({ success: false, message: "Session not found" });
    }

    const { purchaseId } = session.metadata || {};
    if (!purchaseId) {
      return res
        .status(400)
        .json({ success: false, message: "Missing purchaseId in metadata" });
    }

    const purchaseData = await Purchase.findById(purchaseId);
    if (!purchaseData) {
      return res
        .status(404)
        .json({ success: false, message: "Purchase not found" });
    }

    if (purchaseData.status === "completed") {
      return res.json({ success: true, status: "completed" });
    }

    if (session.payment_status === "paid") {
      const userData = await User.findById(purchaseData.userId);
      const courseData = await Course.findById(purchaseData.courseId);

      if (!userData || !courseData) {
        return res
          .status(404)
          .json({ success: false, message: "User or Course not found" });
      }

      if (!courseData.enrolledStudents.some((s) => s.toString() === userData._id.toString())) {
        courseData.enrolledStudents.push(userData._id);
        await courseData.save();
      }

      if (!userData.enrolledCourses.some((c) => c.toString() === courseData._id.toString())) {
        userData.enrolledCourses.push(courseData._id);
        await userData.save();
      }

      purchaseData.status = "completed";
      await purchaseData.save();

      return res.json({ success: true, status: "completed" });
    }

    return res.json({
      success: true,
      status: session.payment_status || "pending",
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
