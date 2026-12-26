import { cacheCatalog } from "../lib/cache.js";
import express from "express";
import { getPublicCategories } from "../controllers/categoryController.js";

const router = express.Router();

// GET /api/categories — public category tree with product counts.
router.get("/", cacheCatalog("categories", 300), getPublicCategories);

export default router;
