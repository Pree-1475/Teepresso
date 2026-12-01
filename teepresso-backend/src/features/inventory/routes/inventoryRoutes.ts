import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import { getInventoryController, updateStockController } from '../controllers/inventoryController.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'manager', 'editor'), getInventoryController);
router.post('/:id/transaction', requireAuth, requireRole('admin', 'manager'), updateStockController);

export default router;
