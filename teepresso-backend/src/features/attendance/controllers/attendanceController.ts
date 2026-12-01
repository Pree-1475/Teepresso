import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';

const getTodayIST = (): string =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const getNowTimeIST = (): string =>
  new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  });

const mapAttendanceRow = (r: any) => ({
  ...r,
  employeeName: r.staffName,
  loginTime: r.checkIn || null,
  logoutTime: r.checkOut || null
});

export const getAttendanceController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const records = await sql`SELECT * FROM attendance ORDER BY "createdAt" DESC`;
    const mapped = records.map(mapAttendanceRow);
    res.json({ success: true, records: mapped, attendance: mapped });
  } catch (err) {
    console.error('Error fetching attendance:', err);
    res.status(500).json({ success: false, message: 'Server error fetching attendance' });
  }
};

export const markAttendanceController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { staffName, employeeName, role, date, status, checkIn, loginTime, checkOut, logoutTime, notes } = req.body;
    const resolvedName = String(staffName || employeeName || req.user?.name || '').trim();
    const resolvedStatus = String(status || 'Present').trim();
    if (!resolvedName || !resolvedStatus) {
      res.status(400).json({ success: false, message: 'Staff name and status are required' });
      return;
    }

    const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const recordDate = String(date || getTodayIST()).trim();
    const resolvedRole = String(role || req.user?.role || 'Staff').trim();
    const resolvedCheckIn = checkIn || loginTime || getNowTimeIST();
    const resolvedCheckOut = checkOut || logoutTime || null;

    await sql`
      INSERT INTO attendance (
        id, "staffName", role, date, status, "checkIn", "checkOut", notes
      ) VALUES (
        ${id}, ${resolvedName}, ${resolvedRole}, ${recordDate}, ${resolvedStatus},
        ${resolvedCheckIn}, ${resolvedCheckOut}, ${notes || ''}
      )
    `;

    const newRecord = mapAttendanceRow({
      id,
      staffName: resolvedName,
      role: resolvedRole,
      date: recordDate,
      status: resolvedStatus,
      checkIn: resolvedCheckIn,
      checkOut: resolvedCheckOut,
      notes: notes || ''
    });
    res.status(201).json({ success: true, record: newRecord });
  } catch (err) {
    console.error('Error marking attendance:', err);
    res.status(500).json({ success: false, message: (err as Error).message || 'Server error' });
  }
};

export const checkInAttendanceController = async (req: Request, res: Response): Promise<void> => {
  req.body = {
    ...req.body,
    status: req.body?.status || 'Present',
    checkOut: null,
    logoutTime: null
  };
  return markAttendanceController(req, res);
};

export const checkOutAttendanceController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id, staffName, employeeName, date, checkOut, logoutTime } = req.body;
    const resolvedCheckOut = String(checkOut || logoutTime || getNowTimeIST()).trim();

    let openRows: any[];
    if (id) {
      openRows = await sql`SELECT * FROM attendance WHERE id = ${String(id)} LIMIT 1`;
    } else {
      const resolvedName = String(staffName || employeeName || req.user?.name || '').trim();
      const targetDate = String(date || getTodayIST()).trim();
      if (!resolvedName) {
        res.status(400).json({ success: false, message: 'Staff name or attendance id is required' });
        return;
      }
      openRows = await sql`
        SELECT * FROM attendance
        WHERE "staffName" = ${resolvedName}
          AND date = ${targetDate}
          AND ("checkOut" IS NULL OR "checkOut" = '')
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
    }

    if (openRows.length === 0) {
      res.status(404).json({ success: false, message: 'No active check-in record found for today' });
      return;
    }

    const targetId = openRows[0].id;
    const updated = await sql`
      UPDATE attendance
      SET "checkOut" = ${resolvedCheckOut}
      WHERE id = ${targetId}
      RETURNING *
    `;

    res.json({ success: true, record: mapAttendanceRow(updated[0]) });
  } catch (err) {
    console.error('Error checking out attendance:', err);
    res.status(500).json({ success: false, message: (err as Error).message || 'Server error' });
  }
};
