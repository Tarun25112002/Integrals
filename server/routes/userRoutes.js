import express from "express";
import {
  getUserData,
  userEnrolledCourses,
  purchaseCourse,
  updateUserCourseProgress,
  getUserCourseProgress,
  getUserAllCourseProgress,
  addUserRating,
  getUserStats,
  verifyStripePayment,
} from "../controllers/userController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const userRouter = express.Router();

// Public: identity comes from the Stripe session_id -> purchase record, not the
// caller's token. Kept above requireAuth so the post-checkout redirect can bind
// the enrollment even when the Stripe webhook can't reach this server (e.g. on
// localhost). This is the reliable enrollment path.
userRouter.get("/verify-payment", verifyStripePayment);

userRouter.use(requireAuth);

userRouter.get("/data", getUserData);
userRouter.get("/enrolled-courses", userEnrolledCourses);
userRouter.get("/stats", getUserStats);
userRouter.post("/purchase", purchaseCourse);
userRouter.post("/update-course-progress", updateUserCourseProgress);
userRouter.post("/get-course-progress", getUserCourseProgress);
userRouter.get("/all-course-progress", getUserAllCourseProgress);
userRouter.post("/add-rating", addUserRating);

export default userRouter;
