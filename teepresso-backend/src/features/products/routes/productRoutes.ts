import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  getProductsController,
  getProductByIdController,
  createProductController,
  updateProductController,
  deleteProductController
} from '../controllers/productController.js';

const router = Router();

router.get('/', getProductsController);
router.get('/:id', getProductByIdController);
router.post('/', requireAuth, requireRole('admin', 'manager'), createProductController);
router.put('/:id', requireAuth, requireRole('admin', 'manager'), updateProductController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager'), deleteProductController);

export default router;
