import { log } from "../lib/log.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import prisma from "../lib/prisma.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCESS_TOKEN_MS = 15 * 60 * 1000;
const REFRESH_TOKEN_MS = 7 * 24 * 60 * 60 * 1000;

const normalizeEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";

const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
});

// Refresh tokens get their own secret when configured; the fallback keeps
// local dev working with only JWT_SECRET set.
const refreshSecret = () =>
  process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name ?? null,
  role: user.role,
});

// Issues a fresh access + refresh cookie pair and stores the refresh
// token's hash so it can be rotated/revoked server-side. The random jti
// makes every refresh token unique even within the same second.
const issueTokens = async (res, user) => {
  res.locals.userId = user.id;
  const payload = { id: user.id, role: user.role };
  const accessToken = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: "15m",
  });
  const refreshToken = jwt.sign(payload, refreshSecret(), {
    expiresIn: "7d",
    jwtid: crypto.randomUUID(),
  });

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_MS),
    },
  });

  res.cookie("token", accessToken, {
    ...cookieOptions(),
    maxAge: ACCESS_TOKEN_MS,
  });
  res.cookie("refreshToken", refreshToken, {
    ...cookieOptions(),
    maxAge: REFRESH_TOKEN_MS,
  });
};

const clearAuthCookies = (res) => {
  res.clearCookie("token", cookieOptions());
  res.clearCookie("refreshToken", cookieOptions());
};

// Register controller. Role is always CUSTOMER here: anything the client
// sends in the body (including role: "ADMIN") is ignored on purpose.
export const registerUser = async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body ?? {};
  const name =
    typeof req.body?.name === "string" && req.body.name.trim()
      ? req.body.name.trim()
      : null;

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
    const user = await prisma.user.create({
      data: { email, passwordHash, name, role: "CUSTOMER" },
    });

    await issueTokens(res, user);
    res.status(201).json({
      message: "User registered successfully",
      user: publicUser(user),
    });
  } catch (err) {
    if (err.code === "P2002") {
      return res.status(400).json({ error: "User already exists" });
    }
    log("error", "Registration error");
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
    if (!user || !isMatch || !user.isActive) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    await issueTokens(res, user);
    res.status(200).json({
      message: "Login successful",
      user: publicUser(user),
    });
  } catch (err) {
    log("error", "Login error");
    res.status(500).json({ error: "Server error during login" });
  }
};

// Refresh with rotation: the presented refresh token is revoked and a new
// pair is issued. Presenting an already-revoked token means it was copied,
// so every session for that user is revoked.
export const refreshToken = async (req, res) => {
  const incomingRefreshToken = req.cookies.refreshToken;

  if (!incomingRefreshToken) {
    return res.status(401).json({ error: "No refresh token provided." });
  }

  try {
    jwt.verify(incomingRefreshToken, refreshSecret());
  } catch (err) {
    clearAuthCookies(res);
    return res
      .status(401)
      .json({ error: "Invalid or expired refresh token." });
  }

  try {
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(incomingRefreshToken) },
      include: { user: true },
    });

    if (!stored) {
      clearAuthCookies(res);
      return res
        .status(401)
        .json({ error: "Invalid or expired refresh token." });
    }

    if (stored.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      clearAuthCookies(res);
      return res
        .status(401)
        .json({ error: "Session revoked. Please log in again." });
    }

    if (!stored.user.isActive) {
      await prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      clearAuthCookies(res);
      return res.status(401).json({ error: "Account disabled" });
    }

    if (stored.expiresAt <= new Date()) {
      clearAuthCookies(res);
      return res
        .status(401)
        .json({ error: "Invalid or expired refresh token." });
    }

    await prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });
    await issueTokens(res, stored.user);

    res.status(200).json({
      message: "Token refreshed successfully",
      user: publicUser(stored.user),
    });
  } catch (err) {
    log("error", "Refresh error");
    res.status(500).json({ error: "Server error during token refresh" });
  }
};

// Logout revokes the presented refresh token server-side, so the cookie
// cannot be replayed after logout.
export const logoutUser = async (req, res) => {
  const incomingRefreshToken = req.cookies.refreshToken;
  if (incomingRefreshToken) {
    try {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(incomingRefreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch (err) {
      log("error", "Logout error");
    }
  }
  clearAuthCookies(res);
  res.status(200).json({ message: "Logged out successfully" });
};

// Current session user, for the frontend AuthContext. requireAuth has
// already loaded req.user from the database.
export const getMe = (req, res) => {
  res.status(200).json({ user: publicUser(req.user) });
};
