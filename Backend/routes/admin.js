import express from "express";
import { getAdminStats, listUsers, updateUserRole } from "../controllers/adminController.js";
import { requireAuth, requireRole } from "../middlewares/authMiddleware.js";

const router = express.Router();

// Every admin route: logged in AND role ADMIN, checked server-side.
router.use(requireAuth, requireRole("ADMIN"));

router.get("/stats", getAdminStats);
router.get("/users", listUsers);
router.patch("/users/:id/role", updateUserRole);

export default router;
