import { Router } from 'express';
import { optionalAuth, requireAuth, requireRole } from '../../../config/auth.js';
import {
  getCombosController,
  getComboByIdController,
  createComboController,
  updateComboController,
  deleteComboController,
  toggleActiveComboController,
} from '../controllers/comboController.js';

const router = Router();

// Public & staff-aware endpoints
router.get('/', optionalAuth, getCombosController);
router.get('/:id', getComboByIdController);

// Admin/Manager endpoints
router.post('/', requireAuth, requireRole('admin', 'manager'), createComboController);
router.put('/:id', requireAuth, requireRole('admin', 'manager'), updateComboController);
router.delete('/:id', requireAuth, requireRole('admin', 'manager'), deleteComboController);
router.patch('/:id/toggle-active', requireAuth, requireRole('admin', 'manager'), toggleActiveComboController);

export default router;
