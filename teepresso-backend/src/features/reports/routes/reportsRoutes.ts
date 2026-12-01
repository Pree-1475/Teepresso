import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import { getReportsController, getAnalyticsController } from '../controllers/reportsController.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'manager'), getReportsController);
router.get('/analytics', requireAuth, requireRole('admin', 'manager'), getAnalyticsController);

export default router;
