import { listCoupons, changeCoupon } from "../controllers/couponController.js";
import { listReviews, moderate } from "../controllers/reviewController.js";
import { imageConfig, uploadImage } from "../controllers/imageController.js";
import { getSystem } from "../controllers/systemController.js";
import express from "express";
import { getAdminStats, listUsers, updateUserRole, updateUserStatus, listAuditLogs } from "../controllers/adminController.js";
import {
  listAdminProducts,
  getAdminProduct,
  createAdminProduct,
  updateAdminProduct,
  updateProductStatus,
  deleteAdminProduct,
  updateVariantStock,
} from "../controllers/adminProductController.js";
import {
  listAdminCategories,
  createAdminCategory,
  updateAdminCategory,
  deleteAdminCategory,
} from "../controllers/categoryController.js";
import { refundAdminOrder, listAdminOrders, getAdminOrder, updateAdminOrderStatus, updateAdminOrderPayment } from "../controllers/adminOrderController.js";
import { requireAuth, requireRole } from "../middlewares/authMiddleware.js";
import { expireUnpaidAdmin } from "../controllers/paymentController.js";

const router = express.Router();

// Every admin route: logged in AND role ADMIN, checked server-side.
router.use(requireAuth, requireRole("ADMIN"));

router.route("/coupons").get(listCoupons).post(changeCoupon);
router.route("/coupons/:id").patch(changeCoupon).delete(changeCoupon);
router.get("/reviews", listReviews);
router.patch("/reviews/:id", moderate);
router.get("/images/config", imageConfig);
router.post("/images", express.raw({ type: "image/*", limit: "5mb", inflate: false }), uploadImage);

router.get("/system", getSystem);
router.get("/stats", getAdminStats);
router.get("/users", listUsers);
router.patch("/users/:id/role", updateUserRole);
router.patch("/users/:id/status", updateUserStatus);
router.get("/audit-logs", listAuditLogs);

router.get("/products", listAdminProducts);
router.get("/products/:id", getAdminProduct);
router.post("/products", createAdminProduct);
router.put("/products/:id", updateAdminProduct);
router.patch("/products/:id/status", updateProductStatus);
router.delete("/products/:id", deleteAdminProduct);
router.patch("/variants/:id/stock", updateVariantStock);

router.get("/categories", listAdminCategories);
router.post("/categories", createAdminCategory);
router.put("/categories/:id", updateAdminCategory);
router.delete("/categories/:id", deleteAdminCategory);


router.get("/orders", listAdminOrders);
router.post("/orders/expire-unpaid", expireUnpaidAdmin);
router.get("/orders/:id", getAdminOrder);
router.patch("/orders/:id/status", updateAdminOrderStatus);
router.post("/orders/:id/refund", refundAdminOrder);
router.patch("/orders/:id/payment", updateAdminOrderPayment);

export default router;
