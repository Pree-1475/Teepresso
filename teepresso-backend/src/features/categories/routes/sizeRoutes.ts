import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  getSizesController,
  createSizeController,
  updateSizeController,
  deleteSizeController,
  reorderSizesController
} from '../controllers/sizeController.js';

const router = Router();

router.get('/', getSizesController);
router.post('/', requireAuth, requireRole('admin', 'manager', 'editor'), createSizeController);
router.post('/reorder', requireAuth, requireRole('admin', 'manager', 'editor'), reorderSizesController);
router.put('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), updateSizeController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), deleteSizeController);

export default router;
