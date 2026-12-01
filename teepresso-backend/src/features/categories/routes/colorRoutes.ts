import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  getColorsController,
  createColorController,
  updateColorController,
  deleteColorController,
  reorderColorsController
} from '../controllers/colorController.js';

const router = Router();

router.get('/', getColorsController);
router.post('/', requireAuth, requireRole('admin', 'manager', 'editor'), createColorController);
router.post('/reorder', requireAuth, requireRole('admin', 'manager', 'editor'), reorderColorsController);
router.put('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), updateColorController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), deleteColorController);

export default router;
