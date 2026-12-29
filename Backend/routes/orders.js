import { previewCoupon } from "../controllers/couponController.js";
import { checkoutLimit } from "../middlewares/limits.js";
import express from "express";
import { createOrder, listMyOrders, getOrder, cancelMyOrder } from "../controllers/orderController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";
import { retryPayment } from "../controllers/paymentController.js";

const router = express.Router();
router.use(requireAuth);
router.post("/coupon", previewCoupon);
router.post("/", checkoutLimit, createOrder);
router.get("/", listMyOrders);
router.get("/:id", getOrder);
router.post("/:id/cancel", cancelMyOrder);
router.post("/:id/payment/retry", retryPayment);
export default router;
