import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
});

// Register controller. Role is always CUSTOMER here: anything the client
// sends in the body (including role: "ADMIN") is ignored on purpose.
export const registerUser = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body ?? {};

  if (!EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: "A valid email is required" });
  }
  if (typeof password !== "string" || password.length < 8) {
    return res
      .status(400)
      .json({ error: "Password must be at least 8 characters" });
  }

  try {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ error: "User already exists" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.create({
      data: { email, passwordHash, role: "CUSTOMER" },
    });

    res.status(201).json({ message: "User registered successfully" });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "User already exists" });
    }
    console.error("Registration error:", err.message);
    res.status(500).json({ error: "Server error during registration" });
  }
};

// Login controller. Unknown email and wrong password return the same
// generic 401 so the API does not reveal which emails are registered.
export const loginUser = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body ?? {};

  if (!email || typeof password !== "string" || !password) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    const isMatch = user
      ? await bcrypt.compare(password, user.passwordHash)
      : false;
    if (!user || !isMatch) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const payload = { id: user.id, role: user.role };
    const accessToken = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "15m",
    });
    const refreshToken = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: "7d",
    });

    res.cookie("token", accessToken, {
      ...cookieOptions(),
      maxAge: 15 * 60 * 1000,
    });
    res.cookie("refreshToken", refreshToken, {
      ...cookieOptions(),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(200).json({
      message: "Login successful",
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Server error during login" });
  }
};

// Refresh Token controller
export const refreshToken = async (req, res) => {
  const incomingRefreshToken = req.cookies.refreshToken;

  if (!incomingRefreshToken) {
    return res.status(401).json({ error: "No refresh token provided." });
  }

  try {
    const decoded = jwt.verify(incomingRefreshToken, process.env.JWT_SECRET);

    const newAccessToken = jwt.sign(
      { id: decoded.id, role: decoded.role },
      process.env.JWT_SECRET,
      { expiresIn: "15m" }
    );

    res.cookie("token", newAccessToken, {
      ...cookieOptions(),
      maxAge: 15 * 60 * 1000,
    });
    res.status(200).json({ message: "Token refreshed successfully" });
  } catch (err) {
    return res
      .status(403)
      .json({ error: "Invalid or expired refresh token." });
  }
};

// Logout controller
export const logoutUser = async (req, res) => {
  res.clearCookie("token", cookieOptions());
  res.clearCookie("refreshToken", cookieOptions());
  res.status(200).json({ message: "Logged out successfully" });
};
