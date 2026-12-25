import express from "express";
import { getPublicCategories } from "../controllers/categoryController.js";

const router = express.Router();

// GET /api/categories — public category tree with product counts.
router.get("/", getPublicCategories);

export default router;
