import { verifyLimit } from "../middlewares/limits.js";
import express from "express";
import { getPaymentConfig, verifyPayment, razorpayWebhook } from "../controllers/paymentController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const router = express.Router();
router.get("/config", getPaymentConfig);
router.post("/verify", requireAuth, verifyLimit, verifyPayment);
// Raw body for this route is mounted in server.js before the JSON
// parser; signature verification needs the exact bytes Razorpay sent.
router.post("/webhook", razorpayWebhook);
export default router;
