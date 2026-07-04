// Diagnostic script - run with: node diagnose.js
import "./configs/env.js";
import connectDB from "./configs/mongodb.js";
import User from "./models/User.js";
import Purchase from "./models/Purchase.js";
import Course from "./models/Course.js";

await connectDB();

console.log("\n=== RECENT PURCHASES (last 10) ===");
const purchases = await Purchase.find().sort({ createdAt: -1 }).limit(10).lean();
for (const p of purchases) {
  console.log(`  Purchase: ${p._id}`);
  console.log(`    courseId: ${p.courseId}`);
  console.log(`    userId  : ${p.userId}`);
  console.log(`    amount  : ${p.amount}`);
  console.log(`    status  : ${p.status}`);
  console.log(`    created : ${p.createdAt}`);
}

if (purchases.length > 0) {
  const latest = purchases[0];
  console.log(`\n=== USER for latest purchase (userId=${latest.userId}) ===`);
  const user = await User.findById(latest.userId).lean();
  if (!user) {
    console.log("  USER NOT FOUND in DB! userId mismatch?");
  } else {
    console.log(`  name           : ${user.name}`);
    console.log(`  email          : ${user.email}`);
    console.log(`  enrolledCourses: [${user.enrolledCourses.join(", ")}]`);
    const isEnrolled = user.enrolledCourses.some(
      (c) => c.toString() === latest.courseId.toString()
    );
    console.log(`  enrolled in purchased course? ${isEnrolled}`);
  }

  console.log(`\n=== COURSE for latest purchase (courseId=${latest.courseId}) ===`);
  const course = await Course.findById(latest.courseId).lean();
  if (!course) {
    console.log("  COURSE NOT FOUND in DB!");
  } else {
    console.log(`  title            : ${course.courseTitle}`);
    console.log(`  enrolledStudents : [${course.enrolledStudents.join(", ")}]`);
    if (user) {
      const isEnrolledInCourse = course.enrolledStudents.some(
        (s) => s.toString() === user._id.toString()
      );
      console.log(`  user in enrolledStudents? ${isEnrolledInCourse}`);
    }
  }
}

console.log("\n=== ALL USERS with enrolledCourses ===");
const usersWithCourses = await User.find({ enrolledCourses: { $not: { $size: 0 } } }).lean();
for (const u of usersWithCourses) {
  console.log(`  ${u.email}: [${u.enrolledCourses.join(", ")}]`);
}
if (usersWithCourses.length === 0) {
  console.log("  No users have enrolled courses!");
}

process.exit(0);
