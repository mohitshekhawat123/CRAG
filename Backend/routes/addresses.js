import express from "express";
import { listAddresses, createAddress, updateAddress, deleteAddress } from "../controllers/addressController.js";
import { requireAuth } from "../middlewares/authMiddleware.js";

const router = express.Router();
router.use(requireAuth);
router.get("/", listAddresses);
router.post("/", createAddress);
router.put("/:id", updateAddress);
router.delete("/:id", deleteAddress);
export default router;
