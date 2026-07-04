import jwt from "jsonwebtoken";
import User from "../models/User.js";

const getTokenFromHeader = (req) => {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token && token !== "null" && token !== "undefined" ? token : null;
};

export const signToken = (user) =>
  jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });

// Attaches req.userId / req.userRole and a req.auth() shim used by controllers.
// Responds 401 when no valid token is present.
export const requireAuth = (req, res, next) => {
  try {
    const token = getTokenFromHeader(req);
    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Not authenticated. Please sign in." });
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.id;
    req.userRole = decoded.role;
    req.auth = () => ({ userId: decoded.id, role: decoded.role });
    next();
  } catch {
    return res
      .status(401)
      .json({ success: false, message: "Session expired. Please sign in again." });
  }
};

// Never rejects; sets identity when a valid token is present.
export const optionalAuth = (req, _res, next) => {
  req.userId = null;
  req.userRole = null;
  req.auth = () => ({ userId: null, role: null });
  const token = getTokenFromHeader(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.userId = decoded.id;
      req.userRole = decoded.role;
      req.auth = () => ({ userId: decoded.id, role: decoded.role });
    } catch {
      // invalid/expired token on a public route -> treat as anonymous
    }
  }
  next();
};

// Requires a signed-in user whose current DB role is educator.
// Role is re-checked against the database so revoking a role takes
// effect immediately, not at token expiry.
export const protectEducator = async (req, res, next) => {
  requireAuth(req, res, async () => {
    try {
      const user = await User.findById(req.userId).select("role");
      if (!user || user.role !== "educator") {
        return res
          .status(403)
          .json({ success: false, message: "Unauthorized Access" });
      }
      next();
    } catch (error) {
      return res
        .status(500)
        .json({ success: false, message: "Authentication service error" });
    }
  });
};
