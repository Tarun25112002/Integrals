import Course from "../models/Course.js";
import cloudinary from "../configs/cloudinary.js";
import Purchase from "../models/Purchase.js";
import User from "../models/User.js";

export const addCourse = async (req, res) => {
  try {
    const { courseData } = req.body;
    const imageFile = req.file;
    const educatorId = req.auth().userId;

    if (!imageFile) {
      return res.json({ success: false, message: "Thumbnail Not Attached" });
    }

    let parsedCourseData;
    try {
      parsedCourseData = JSON.parse(courseData);
    } catch {
      return res.status(400).json({ success: false, message: "Invalid course data" });
    }

    // Only accept whitelisted fields; ownership comes from the token.
    // Free-tier courses are pinned to ₹0 and skip payment at checkout.
    const isFree = Boolean(parsedCourseData.isFree);
    const price = isFree ? 0 : Number(parsedCourseData.coursePrice);
    const discount = isFree
      ? 0
      : Math.min(Math.max(Number(parsedCourseData.discount) || 0, 0), 100);
    if (
      typeof parsedCourseData.courseTitle !== "string" ||
      !parsedCourseData.courseTitle.trim() ||
      typeof parsedCourseData.courseDescription !== "string" ||
      !parsedCourseData.courseDescription.trim() ||
      isNaN(price) ||
      price < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Course title, description and a valid price are required",
      });
    }

    const imageUpload = await cloudinary.uploader.upload(imageFile.path, {
      folder: "course-thumbnails",
    });

    const newCourse = await Course.create({
      courseTitle: parsedCourseData.courseTitle.trim(),
      courseDescription: parsedCourseData.courseDescription,
      coursePrice: price,
      isFree,
      discount,
      courseContent: Array.isArray(parsedCourseData.courseContent)
        ? parsedCourseData.courseContent
        : [],
      isPublished:
        parsedCourseData.isPublished !== undefined
          ? Boolean(parsedCourseData.isPublished)
          : true,
      educator: educatorId,
      courseThumbnail: imageUpload.secure_url,
    });

    res.json({
      success: true,
      message: "Course Added Successfully",
      course: newCourse,
    });
  } catch (error) {
    console.error("Error adding course:", error);
    res.status(500).json({ success: false, message: "Failed to add course" });
  }
};

export const getEducatorCoursses = async (req, res) => {
  try {
    const educator = req.auth().userId;
    const courses = await Course.find({ educator });
    res.json({ success: true, courses });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const educatorDashboardData = async (req, res) => {
  try {
    const educator = req.auth().userId;
    const courses = await Course.find({ educator });
    const totalCourses = courses.length;
    const publishedCourses = courses.filter((c) => c.isPublished).length;
    const courseIds = courses.map((course) => course._id);
    const purchases = await Purchase.find({
      courseId: { $in: courseIds },
      status: "completed",
    });
    const totalEarnings = purchases.reduce(
      (sum, purchase) => sum + purchase.amount,
      0,
    );

    // Batch fetch all enrolled students instead of N+1 queries.
    // Dedupe across courses so a student enrolled in several courses counts once.
    const allStudentIds = [
      ...new Set(courses.flatMap((c) => c.enrolledStudents.map(String))),
    ];
    const totalStudents = allStudentIds.length;
    const students = await User.find(
      { _id: { $in: allStudentIds } },
      "name imageUrl",
    );
    const studentMap = new Map(students.map((s) => [s._id.toString(), s]));

    const enrolledStudentsData = [];
    for (const course of courses) {
      for (const studentId of course.enrolledStudents) {
        const student = studentMap.get(studentId.toString());
        if (student) {
          enrolledStudentsData.push({
            courseTitle: course.courseTitle,
            student,
          });
        }
      }
    }
    res.json({
      success: true,
      dashboardData: {
        totalEarnings,
        totalCourses,
        publishedCourses,
        totalStudents,
        enrolledStudentsData,
      },
    });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const getEnrolledStudents = async (req, res) => {
  try {
    const educator = req.auth().userId;
    const courses = await Course.find({ educator });
    const courseIds = courses.map((course) => course._id);
    const purchases = await Purchase.find({
      courseId: { $in: courseIds },
      status: "completed",
    })
      .populate("userId", "name imageUrl")
      .populate("courseId", "courseTitle");
    const enrolledStudents = purchases.map((purchase) => ({
      student: purchase.userId,
      courseTitle: purchase.courseId.courseTitle,
      purchaseDate: purchase.createdAt,
    }));
    res.json({ success: true, enrolledStudents });
  } catch (error) {
    res.json({ success: false, message: error.message });
  }
};

export const updateCourse = async (req, res) => {
  try {
    const educatorId = req.auth().userId;
    const courseId = req.params.id;

    const course = await Course.findById(courseId);
    if (!course) {
      return res.json({ success: false, message: "Course not found" });
    }

    // Fix: Convert both to strings for comparison
    if (course.educator.toString() !== educatorId.toString()) {
      return res.json({ success: false, message: "Unauthorized Access" });
    }

    let parsedCourseData = {};
    if (req.body?.courseData) {
      try {
        parsedCourseData = JSON.parse(req.body.courseData);
      } catch (e) {
        return res.json({ success: false, message: "Invalid course data" });
      }
    } else {
      parsedCourseData = req.body || {};
    }

    const updates = {};

    if (typeof parsedCourseData.courseTitle === "string") {
      updates.courseTitle = parsedCourseData.courseTitle.trim();
    }
    if (typeof parsedCourseData.courseDescription === "string") {
      updates.courseDescription = parsedCourseData.courseDescription;
    }
    // A course is free either via the explicit toggle or an incoming ₹0 price.
    const willBeFree =
      parsedCourseData.isFree !== undefined
        ? Boolean(parsedCourseData.isFree)
        : Number(parsedCourseData.coursePrice) === 0;
    if (parsedCourseData.isFree !== undefined) {
      updates.isFree = Boolean(parsedCourseData.isFree);
    }
    if (parsedCourseData.coursePrice !== undefined) {
      const price = willBeFree ? 0 : Number(parsedCourseData.coursePrice);
      if (isNaN(price) || price < 0 || (!willBeFree && price === 0)) {
        return res.json({ success: false, message: "Invalid price" });
      }
      updates.coursePrice = price;
    }
    if (willBeFree) {
      updates.coursePrice = 0;
      updates.discount = 0;
    }
    if (!willBeFree && parsedCourseData.discount !== undefined) {
      const discount = Math.min(
        Math.max(Number(parsedCourseData.discount) || 0, 0),
        100,
      );
      updates.discount = discount;
    }
    if (Array.isArray(parsedCourseData.courseContent)) {
      updates.courseContent = parsedCourseData.courseContent;
    }
    if (parsedCourseData.isPublished !== undefined) {
      updates.isPublished = Boolean(parsedCourseData.isPublished);
    }

    if (req.file) {
      const imageUpload = await cloudinary.uploader.upload(req.file.path, {
        folder: "course-thumbnails",
      });
      updates.courseThumbnail = imageUpload.secure_url;
    }

    Object.assign(course, updates);
    await course.save();

    return res.json({ success: true, course });
  } catch (error) {
    return res.json({ success: false, message: error.message });
  }
};

export const deleteCourse = async (req, res) => {
  try {
    const educatorId = req.auth().userId;
    const courseId = req.params.id;

    const course = await Course.findById(courseId);
    if (!course) {
      return res.json({ success: false, message: "Course not found" });
    }

    if (course.educator.toString() !== educatorId.toString()) {
      return res.json({ success: false, message: "Unauthorized Access" });
    }

    // Delete thumbnail from Cloudinary if it's a cloudinary URL
    if (course.courseThumbnail && course.courseThumbnail.includes("cloudinary")) {
      const publicId = course.courseThumbnail
        .split("/")
        .slice(-2)
        .join("/")
        .replace(/\.[^/.]+$/, "");
      await cloudinary.uploader.destroy(publicId).catch(() => {});
    }

    await Course.findByIdAndDelete(courseId);
    return res.json({ success: true, message: "Course deleted successfully" });
  } catch (error) {
    return res.json({ success: false, message: error.message });
  }
};
