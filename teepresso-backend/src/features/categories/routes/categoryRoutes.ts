import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  getCategoriesController,
  createCategoryController,
  updateCategoryController,
  deleteCategoryController,
  reorderCategoriesController
} from '../controllers/categoryController.js';

const router = Router();

router.get('/', getCategoriesController);
router.post('/', requireAuth, requireRole('admin', 'manager', 'editor'), createCategoryController);
router.post('/reorder', requireAuth, requireRole('admin', 'manager', 'editor'), reorderCategoriesController);
router.put('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), updateCategoryController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), deleteCategoryController);

export default router;
