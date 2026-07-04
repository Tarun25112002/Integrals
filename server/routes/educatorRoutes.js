import express from "express";
import {
  addCourse,
  getEducatorCoursses,
  educatorDashboardData,
  getEnrolledStudents,
  updateCourse,
  deleteCourse,
} from "../controllers/educatorController.js";
import upload from "../configs/multer.js";
import { protectEducator } from "../middlewares/authMiddleware.js";

const educatorRouter = express.Router();

educatorRouter.post(
  "/add-course",
  protectEducator,
  upload.single("image"),
  addCourse
);
educatorRouter.get("/courses", protectEducator, getEducatorCoursses);
educatorRouter.get("/dashboard", protectEducator, educatorDashboardData);
educatorRouter.get("/enrolled-students", protectEducator, getEnrolledStudents);
educatorRouter.put(
  "/course/:id",
  protectEducator,
  upload.single("image"),
  updateCourse
);
educatorRouter.delete("/course/:id", protectEducator, deleteCourse);

export default educatorRouter;
