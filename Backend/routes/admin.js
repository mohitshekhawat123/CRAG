import express from "express";
import { getAdminStats, listUsers, updateUserRole } from "../controllers/adminController.js";
import {
  listAdminProducts,
  getAdminProduct,
  createAdminProduct,
  updateAdminProduct,
  updateProductStatus,
  deleteAdminProduct,
  updateVariantStock,
} from "../controllers/adminProductController.js";
import { requireAuth, requireRole } from "../middlewares/authMiddleware.js";

const router = express.Router();

// Every admin route: logged in AND role ADMIN, checked server-side.
router.use(requireAuth, requireRole("ADMIN"));

router.get("/stats", getAdminStats);
router.get("/users", listUsers);
router.patch("/users/:id/role", updateUserRole);

router.get("/products", listAdminProducts);
router.get("/products/:id", getAdminProduct);
router.post("/products", createAdminProduct);
router.put("/products/:id", updateAdminProduct);
router.patch("/products/:id/status", updateProductStatus);
router.delete("/products/:id", deleteAdminProduct);
router.patch("/variants/:id/stock", updateVariantStock);

export default router;
