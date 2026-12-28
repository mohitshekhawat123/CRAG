import { myReview, saveReview } from "../controllers/reviewController.js";
import { requireAuth, requireRole } from "../middlewares/authMiddleware.js";
import { cacheCatalog } from "../lib/cache.js";
import express from 'express';
import { getProducts, getProductByIdOrSlug } from '../controllers/productController.js';

const router = express.Router();

router.route("/:id/review")
  .all(requireAuth, requireRole("CUSTOMER"))
  .get(myReview).put(saveReview);

// GET /api/products
router.get('/', cacheCatalog("list", 60), getProducts);
router.get('/:idOrSlug', cacheCatalog("detail", 60), getProductByIdOrSlug);

export default router;
