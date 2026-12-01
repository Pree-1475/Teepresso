import { Router } from 'express';
import { optionalAuth, requireAuth, requireRole } from '../../../config/auth.js';
import {
  getOrdersController,
  getMyOrdersController,
  trackOrderController,
  createOrderController,
  createOfflineOrderController,
  collectQRPaymentController,
  confirmOfflinePaymentController,
  updateOrderStageController,
  updateOrderMockupController,
  updateDispatchController,
  updateOrderFullController,
  uploadVoiceNoteController
} from '../controllers/orderController.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'manager', 'editor'), getOrdersController);
router.get('/my', requireAuth, getMyOrdersController);
router.get('/track', optionalAuth, trackOrderController);
router.post('/create', requireAuth, createOrderController);
router.post('/upload-voice', requireAuth, uploadVoiceNoteController);
router.post('/offline', requireAuth, requireRole('admin', 'manager'), createOfflineOrderController);
router.get('/:id/payment-qr', requireAuth, requireRole('admin', 'manager'), collectQRPaymentController);
router.post('/:id/confirm-payment', requireAuth, requireRole('admin', 'manager'), confirmOfflinePaymentController);
router.put('/:id/stage', requireAuth, requireRole('admin', 'manager'), updateOrderStageController);
router.put('/:id/mockup', optionalAuth, updateOrderMockupController);
router.put('/:id/dispatch', requireAuth, requireRole('admin', 'manager'), updateDispatchController);
router.put('/:id', requireAuth, requireRole('admin', 'manager', 'editor'), updateOrderFullController);

export default router;
