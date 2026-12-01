import { Router } from 'express';
import { optionalAuth, requireAuth, requireRole } from '../../../config/auth.js';
import {
  getSettingsController,
  updateSettingsController
} from '../controllers/settingsController.js';

const router = Router();

router.get('/', optionalAuth, getSettingsController);
router.post('/', requireAuth, requireRole('admin', 'manager'), updateSettingsController);

export default router;
