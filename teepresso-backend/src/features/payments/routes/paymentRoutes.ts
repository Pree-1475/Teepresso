import { Router } from 'express';
import { requireAuth } from '../../../config/auth.js';
import {
  createPaymentOrderController,
  getPaymentConfigController,
  verifyPaymentController,
} from '../controllers/paymentController.js';

const router = Router();

router.get('/config', getPaymentConfigController);
router.post('/create-order', requireAuth, createPaymentOrderController);
router.post('/verify', requireAuth, verifyPaymentController);

export default router;
