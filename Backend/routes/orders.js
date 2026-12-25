import express from "express";
import { createOrder, listMyOrders, getOrder, cancelMyOrder } from "../controllers/orderController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const router = express.Router();
router.use(requireAuth);
router.post("/", createOrder);
router.get("/", listMyOrders);
router.get("/:id", getOrder);
router.post("/:id/cancel", cancelMyOrder);
export default router;
