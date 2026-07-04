import express from "express";
import {
  getAllCourse,
  getCourseId,
  getCourseReviews,
  getTestimonials,
} from "../controllers/courseController.js";

const courseRouter = express.Router();

// Public catalog can be cached briefly; course detail is user-specific
const publicCache = (_req, res, next) => {
  res.set("Cache-Control", "public, max-age=300");
  next();
};

courseRouter.get("/all", publicCache, getAllCourse);
courseRouter.get("/testimonials", publicCache, getTestimonials);
courseRouter.get("/:id/reviews", getCourseReviews);
courseRouter.get("/:id", getCourseId);

export default courseRouter;
