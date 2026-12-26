import { log } from "../lib/log.js";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";

// Verifies the access cookie and loads the current user from the database,
// so role changes and deleted accounts take effect immediately instead of
// waiting for the token to expire. Attaches req.user = { id, email, name, role }.
export const requireAuth = async (req, res, next) => {
  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token." });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, email: true, name: true, role: true, isActive: true },
    });
    if (!user) {
      return res.status(401).json({ error: "Invalid or expired token." });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: "Account disabled" });
    }
    req.user = user;
    next();
  } catch (err) {
    log("error", "Auth middleware error");
    res.status(500).json({ error: "Server error during authentication" });
  }
};

// Role guard, used after requireAuth: requireRole("ADMIN").
export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ error: "Access denied. No token provided." });
  }
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ error: "Forbidden. Insufficient role." });
  }
  next();
};

export default requireAuth;
