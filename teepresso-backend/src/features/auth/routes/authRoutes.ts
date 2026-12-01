import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import {
  loginController,
  registerController,
  getUsersController,
  getCustomersController,
  createCustomerController,
  otpLoginController,
  createUserController,
  updateUserController,
  deleteUserController
} from '../controllers/authController.js';

const router = Router();

router.post('/login', loginController);
router.post('/register', registerController);
router.post('/otp-login', otpLoginController);

router.get('/users', requireAuth, requireRole('admin'), getUsersController);
router.post('/users', requireAuth, requireRole('admin'), createUserController);
router.put('/users/:id', requireAuth, requireRole('admin'), updateUserController);
router.delete('/users/:id', requireAuth, requireRole('admin'), deleteUserController);

router.get('/customers', requireAuth, requireRole('admin', 'manager'), getCustomersController);
router.post('/customers', requireAuth, requireRole('admin', 'manager'), createCustomerController);

export default router;
