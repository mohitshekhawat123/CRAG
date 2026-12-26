import { authLimit } from "../middlewares/limits.js";
import express from "express";
import { registerUser, loginUser, refreshToken, logoutUser, getMe } from "../controllers/authcontrollers.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const router = express.Router();

router.post("/register", authLimit, registerUser);
router.post("/login", authLimit, loginUser);
router.post("/refresh", refreshToken);
router.post("/logout", logoutUser);
router.get("/me", requireAuth, getMe);

export default router;
