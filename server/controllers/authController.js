import bcrypt from "bcryptjs";
import crypto from "crypto";
import User from "../models/User.js";
import { signToken } from "../middlewares/authMiddleware.js";
import { sendEmail } from "../configs/email.js";
import { welcomeEmail, passwordResetEmail } from "../utils/emailTemplates.js";

const SALT_ROUNDS = 12;
const RESET_TOKEN_TTL_MINUTES = 30;

const getClientUrl = () =>
  (process.env.CLIENT_URL ||
    (process.env.ALLOWED_ORIGINS || "http://localhost:5173").split(",")[0]
  ).trim().replace(/\/$/, "");

const hashResetToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  imageUrl: user.imageUrl,
  role: user.role,
  enrolledCourses: user.enrolledCourses,
  createdAt: user.createdAt,
});

const defaultAvatar = (name) =>
  `https://ui-avatars.com/api/?background=2563eb&color=fff&bold=true&name=${encodeURIComponent(
    name
  )}`;

const isValidEmail = (email) =>
  typeof email === "string" &&
  email.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const isStrongPassword = (password) =>
  typeof password === "string" &&
  password.length >= 8 &&
  password.length <= 128 &&
  /[a-zA-Z]/.test(password) &&
  /\d/.test(password);

export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    if (typeof name !== "string" || name.trim().length < 2) {
      return res
        .status(400)
        .json({ success: false, message: "Please enter your full name" });
    }
    if (!isValidEmail(email)) {
      return res
        .status(400)
        .json({ success: false, message: "Please enter a valid email address" });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Password must be 8+ characters and include a letter and a number",
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    const hashed = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashed,
      imageUrl: defaultAvatar(name.trim()),
    });

    const token = signToken(user);
    res.status(201).json({ success: true, token, user: publicUser(user) });

    // Fire-and-forget: never block or fail registration on email delivery
    sendEmail({
      to: user.email,
      ...welcomeEmail({ name: user.name.split(" ")[0], clientUrl: getClientUrl() }),
    }).catch((err) => console.error("Welcome email failed:", err.message));
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }
    console.error("Register error:", error);
    res
      .status(500)
      .json({ success: false, message: "Could not create account. Try again." });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!isValidEmail(email) || typeof password !== "string" || !password) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid email or password" });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select(
      "+password"
    );
    // Same message for unknown email, missing password hash, and wrong password
    // (no user enumeration). Legacy accounts migrated without a local password
    // have no hash - they must set one via the forgot-password flow, so bcrypt
    // is never called with an undefined hash.
    if (!user || !user.password) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password" });
    }
    if (!(await bcrypt.compare(password, user.password))) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid email or password" });
    }

    const token = signToken(user);
    res.json({ success: true, token, user: publicUser(user) });
  } catch (error) {
    console.error("Login error:", error);
    res
      .status(500)
      .json({ success: false, message: "Could not sign in. Try again." });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.json({ success: true, user: publicUser(user) });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not load profile" });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { name } = req.body || {};
    if (typeof name !== "string" || name.trim().length < 2 || name.length > 80) {
      return res
        .status(400)
        .json({ success: false, message: "Please enter a valid name" });
    }
    const user = await User.findByIdAndUpdate(
      req.userId,
      { name: name.trim() },
      { new: true, runValidators: true }
    );
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    res.json({ success: true, user: publicUser(user) });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not update profile" });
  }
};

export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        success: false,
        message: "New password must be 8+ characters and include a letter and a number",
      });
    }
    const user = await User.findById(req.userId).select("+password");
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    // Accounts without a local password (migrated) must use the reset flow
    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "Set a password using 'Forgot password' before changing it.",
      });
    }
    if (!(await bcrypt.compare(currentPassword || "", user.password))) {
      return res
        .status(401)
        .json({ success: false, message: "Current password is incorrect" });
    }
    user.password = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await user.save();
    res.json({ success: true, message: "Password updated successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Could not change password" });
  }
};

// Always responds with the same generic message so attackers cannot probe
// which email addresses have accounts (no user enumeration).
export const forgotPassword = async (req, res) => {
  const generic = {
    success: true,
    message:
      "If an account exists for that email, a password reset link has been sent.",
  };
  try {
    const { email } = req.body || {};
    if (!isValidEmail(email)) return res.json(generic);

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) return res.json(generic);

    const rawToken = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = hashResetToken(rawToken);
    user.resetPasswordExpires = new Date(
      Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000
    );
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${getClientUrl()}/reset-password/${rawToken}`;
    await sendEmail({
      to: user.email,
      ...passwordResetEmail({
        name: user.name.split(" ")[0],
        resetUrl,
        expiresMinutes: RESET_TOKEN_TTL_MINUTES,
      }),
    });

    res.json(generic);
  } catch (error) {
    console.error("Forgot password error:", error);
    // Still generic: do not reveal whether the account exists
    res.json(generic);
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (typeof token !== "string" || token.length < 32) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid reset link" });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Password must be 8+ characters and include a letter and a number",
      });
    }

    const user = await User.findOne({
      resetPasswordToken: hashResetToken(token),
      resetPasswordExpires: { $gt: new Date() },
    }).select("+password +resetPasswordToken +resetPasswordExpires");

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "This reset link is invalid or has expired. Please request a new one.",
      });
    }

    user.password = await bcrypt.hash(password, SALT_ROUNDS);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    res.json({
      success: true,
      message: "Password reset successfully. You can now sign in.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res
      .status(500)
      .json({ success: false, message: "Could not reset password. Try again." });
  }
};

// Upgrades the signed-in user to educator and returns a fresh token
// carrying the new role.
export const becomeEducator = async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.userId,
      { role: "educator" },
      { new: true }
    );
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    const token = signToken(user);
    res.json({
      success: true,
      message: "Role updated to educator successfully",
      token,
      user: publicUser(user),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Error updating role" });
  }
};
