import express from 'express';
import { getProducts, getProductByIdOrSlug } from '../controllers/productController.js';

const router = express.Router();

// GET /api/products
router.get('/', getProducts);
router.get('/:idOrSlug', getProductByIdOrSlug);

export default router;
