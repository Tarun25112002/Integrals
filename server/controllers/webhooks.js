import User from "../models/User.js";
import "../configs/env.js";
import Stripe from "stripe";
import Purchase from "../models/Purchase.js";
import Course from "../models/Course.js";

const stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY);

export const stripeWebhooks = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  let event;

  try {
    event = stripeInstance.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {

    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;

        if (session.payment_status !== "paid") {
          return res
            .status(200)
            .json({ received: true, message: "Payment not paid yet" });
        }

        const { purchaseId } = session.metadata || {};

        if (!purchaseId) {
          console.error("No purchaseId found in session metadata");
          console.error("Available metadata:", session.metadata);
          return res
            .status(200)
            .json({ received: true, error: "No purchaseId in metadata" });
        }

        const purchaseData = await Purchase.findById(purchaseId);

        if (!purchaseData) {
          console.error(`Purchase not found: ${purchaseId}`);
          return res
            .status(200)
            .json({ received: true, error: "Purchase not found" });
        }


        if (purchaseData.status === "completed") {
          return res
            .status(200)
            .json({ received: true, message: "Already completed" });
        }

        const userData = await User.findById(purchaseData.userId);
        const courseData = await Course.findById(purchaseData.courseId);

        if (!userData || !courseData) {
          console.error("User or Course not found");
          console.error(
            `User: ${userData ? "found" : "not found"}, Course: ${
              courseData ? "found" : "not found"
            }`
          );
          return res
            .status(200)
            .json({ received: true, error: "User or Course not found" });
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

        return res
          .status(200)
          .json({ received: true, success: true, purchaseId });
      }
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const { purchaseId } = session.metadata;

        if (!purchaseId) {
          console.error("No purchaseId found in session metadata");
          break;
        }

        const purchaseData = await Purchase.findById(purchaseId);

        if (!purchaseData) {
          console.error(`Purchase not found: ${purchaseId}`);
          break;
        }

        const userData = await User.findById(purchaseData.userId);
        const courseData = await Course.findById(purchaseData.courseId);

        if (!userData || !courseData) {
          console.error("User or Course not found");
          break;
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

        break;
      }
      case "checkout.session.async_payment_failed": {
        const session = event.data.object;
        const { purchaseId } = session.metadata;

        if (purchaseId) {
          const purchaseData = await Purchase.findById(purchaseId);
          if (purchaseData) {
            purchaseData.status = "failed";
            await purchaseData.save();
          }
        }
        break;
      }
      default:
        return res
          .status(200)
          .json({ received: true, message: `Unhandled event: ${event.type}` });
    }

    res.status(200).json({ received: true });
  } catch (error) {
    console.error("Error handling webhook:", error);
    console.error("Error stack:", error.stack);
    res
      .status(500)
      .json({ error: "Internal Server Error", message: error.message });
  }
};
