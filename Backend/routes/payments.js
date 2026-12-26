import express from "express";
import { getPaymentConfig, verifyPayment } from "../controllers/paymentController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const router = express.Router();
router.get("/config", getPaymentConfig);
router.post("/verify", requireAuth, verifyPayment);
export default router;
