import { Router } from 'express';
import { requireAuth, requireRole } from '../../../config/auth.js';
import { getAttendanceController, checkInAttendanceController, checkOutAttendanceController } from '../controllers/attendanceController.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'manager'), getAttendanceController);
router.post('/check-in', requireAuth, requireRole('admin', 'manager', 'editor'), checkInAttendanceController);
router.post('/check-out', requireAuth, requireRole('admin', 'manager', 'editor'), checkOutAttendanceController);

export default router;
