import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  getPatternsController,
  createPatternController,
  updatePatternController,
  deletePatternController,
  reorderPatternsController
} from '../controllers/patternController.js';

const router = Router();

router.get('/', getPatternsController);
router.post('/', requireAuth, requireRole('admin', 'manager', 'editor'), createPatternController);
router.post('/reorder', requireAuth, requireRole('admin', 'manager', 'editor'), reorderPatternsController);
router.put('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), updatePatternController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), deletePatternController);

export default router;
