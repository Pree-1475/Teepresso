import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { hashPassword, signToken, verifyPassword } from '../../../config/auth.js';

const normalizeEmail = (email: unknown): string =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

const normalizePhone = (phone: unknown): string =>
  typeof phone === 'string' ? phone.trim().replace(/[\s\-()]+/g, '') : '';

const sanitizeUser = (u: any) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone ?? null,
  role: u.role || 'customer',
  orgName: u.orgName ?? null,
  orgType: u.orgType ?? null,
  createdAt: u.createdAt,
});

const sanitizeCustomer = (u: any) => ({
  ...sanitizeUser(u),
  totalOrders: Number(u.totalOrders || 0),
  totalSpent: Number(u.totalSpent || 0),
  lastOrderDate: u.lastOrderDate || 'No orders yet',
});

const isValidEmail = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export const loginController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { emailOrPhone, password } = req.body;
    const rawIdentifier = typeof emailOrPhone === 'string' ? emailOrPhone.trim() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!rawIdentifier || !rawPassword) {
      res.status(400).json({ success: false, message: 'Email or phone and password are required' });
      return;
    }

    const emailLower = rawIdentifier.toLowerCase();
    const compactPhone = normalizePhone(rawIdentifier);

    const users = await sql`
      SELECT id, name, email, phone, password, role, "orgName", "orgType", "createdAt"
      FROM users
      WHERE LOWER(email) = ${emailLower}
         OR (
           ${compactPhone} <> ''
           AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(phone, '')), ' ', ''), '-', ''), '(', ''), ')', '') = ${compactPhone}
         )
      LIMIT 1
    `;

    if (users.length === 0) {
      res.status(401).json({ success: false, message: 'Invalid email/phone or password' });
      return;
    }

    const user = users[0];
    if (!user.password || !String(user.password).trim()) {
      res.status(401).json({ success: false, message: 'Password login is not enabled for this account' });
      return;
    }

    const { ok, needsRehash } = verifyPassword(rawPassword, user.password);
    if (!ok) {
      res.status(401).json({ success: false, message: 'Invalid email/phone or password' });
      return;
    }

    if (needsRehash) {
      const upgradedHash = hashPassword(rawPassword);
      await sql`UPDATE users SET password = ${upgradedHash} WHERE id = ${user.id}`;
    }

    const safeUser = sanitizeUser(user);
    const token = signToken({
      id: safeUser.id,
      name: safeUser.name,
      email: safeUser.email,
      phone: safeUser.phone,
      role: safeUser.role,
    });

    res.json({
      success: true,
      message: 'Authentication successful',
      token,
      user: safeUser,
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const registerController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, password, orgName, orgType } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = normalizeEmail(email);
    const cleanPhone = normalizePhone(phone);
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanName || !cleanEmail || !cleanPhone || !rawPassword) {
      res.status(400).json({ success: false, message: 'Name, email, phone, and password are required' });
      return;
    }

    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ success: false, message: 'Please provide a valid email address' });
      return;
    }

    if (rawPassword.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters long' });
      return;
    }

    const existing = await sql`
      SELECT id FROM users
      WHERE LOWER(email) = ${cleanEmail}
         OR (
           ${cleanPhone} <> ''
           AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(phone, '')), ' ', ''), '-', ''), '(', ''), ')', '') = ${cleanPhone}
         )
      LIMIT 1
    `;

    if (existing.length > 0) {
      res.status(409).json({ success: false, message: 'An account with this email or phone already exists' });
      return;
    }

    const id = `usr_${crypto.randomUUID()}`;
    const role = 'customer';
    const passwordHash = hashPassword(rawPassword);
    const cleanOrgName = typeof orgName === 'string' && orgName.trim() ? orgName.trim() : null;
    const cleanOrgType = typeof orgType === 'string' && orgType.trim() ? orgType.trim() : null;

    const inserted = await sql`
      INSERT INTO users (id, name, email, phone, role, password, "orgName", "orgType")
      VALUES (${id}, ${cleanName}, ${cleanEmail}, ${cleanPhone}, ${role}, ${passwordHash}, ${cleanOrgName}, ${cleanOrgType})
      RETURNING id, name, email, phone, role, "orgName", "orgType", "createdAt"
    `;

    const safeUser = sanitizeUser(inserted[0]);
    const token = signToken({
      id: safeUser.id,
      name: safeUser.name,
      email: safeUser.email,
      phone: safeUser.phone,
      role: safeUser.role,
    });

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      token,
      user: safeUser,
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'An account with this email or phone already exists' });
      return;
    }
    console.error('Register error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const getUsersController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const users = await sql`
      SELECT id, name, email, phone, role, "orgName", "orgType", "totalOrders", "totalSpent", "lastOrderDate", "createdAt"
      FROM users
      ORDER BY "createdAt" DESC
    `;
    res.json({ success: true, users: users.map(sanitizeUser) });
  } catch (err) {
    console.error('Error fetching users:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const getCustomersController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const customers = await sql`
      SELECT
        u.id,
        u.name,
        u.email,
        u.phone,
        u.role,
        u."orgName",
        u."orgType",
        u."createdAt",
        COUNT(o.id)::int AS "totalOrders",
        COALESCE(SUM(o."totalAmount"), 0)::int AS "totalSpent",
        COALESCE(
          (ARRAY_AGG(o."orderDate" ORDER BY o."createdAt" DESC) FILTER (WHERE o.id IS NOT NULL))[1],
          u."lastOrderDate",
          'No orders yet'
        ) AS "lastOrderDate"
      FROM users u
      LEFT JOIN orders o
        ON (
          (NULLIF(LOWER(TRIM(u.email)), '') IS NOT NULL AND LOWER(TRIM(COALESCE(o.email, ''))) = LOWER(TRIM(u.email)))
          OR
          (
            NULLIF(REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(u.phone, '')), ' ', ''), '-', ''), '(', ''), ')', ''), '') IS NOT NULL
            AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(o.phone, '')), ' ', ''), '-', ''), '(', ''), ')', '')
              = REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(u.phone, '')), ' ', ''), '-', ''), '(', ''), ')', '')
          )
        )
      WHERE u.role = 'customer' OR u.role IS NULL
      GROUP BY u.id, u.name, u.email, u.phone, u.role, u."orgName", u."orgType", u."lastOrderDate", u."createdAt"
      ORDER BY u."createdAt" DESC
    `;

    res.json({ success: true, customers: customers.map(sanitizeCustomer) });
  } catch (err) {
    console.error('Error fetching dynamic customers:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const createCustomerController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, orgName, orgType, password } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = normalizeEmail(email);

    if (!cleanName || !cleanEmail) {
      res.status(400).json({ success: false, message: 'Customer name and email are required' });
      return;
    }

    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ success: false, message: 'Please provide a valid email address' });
      return;
    }

    const cleanPhone = typeof phone === 'string' && phone.trim() ? normalizePhone(phone) : null;
    const cleanOrgName = typeof orgName === 'string' && orgName.trim() ? orgName.trim() : null;
    const cleanOrgType = typeof orgType === 'string' && orgType.trim() ? orgType.trim() : null;
    const rawPassword =
      typeof password === 'string' && password.trim()
        ? password
        : crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(rawPassword);
    const id = `c_${crypto.randomUUID()}`;

    const inserted = await sql`
      INSERT INTO users (id, name, email, phone, role, password, "orgName", "orgType")
      VALUES (${id}, ${cleanName}, ${cleanEmail}, ${cleanPhone}, 'customer', ${passwordHash}, ${cleanOrgName}, ${cleanOrgType})
      RETURNING id, name, email, phone, role, "orgName", "orgType", "totalOrders", "totalSpent", "lastOrderDate", "createdAt"
    `;

    res.status(201).json({
      success: true,
      message: 'Customer created successfully',
      customer: sanitizeCustomer(inserted[0]),
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'A customer with this email already exists' });
      return;
    }
    console.error('Error creating customer:', err);
    res.status(500).json({ success: false, message: 'Server error creating customer' });
  }
};

export const otpLoginController = async (_req: Request, res: Response): Promise<void> => {
  res.status(410).json({
    success: false,
    message: 'OTP login is disabled until OTP verification is configured.',
  });
};

export const createUserController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, phone, role, password, orgName, orgType } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = normalizeEmail(email);
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanName || !cleanEmail || !rawPassword.trim()) {
      res.status(400).json({ success: false, message: 'Name, email, and password are required' });
      return;
    }

    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ success: false, message: 'Please provide a valid email address' });
      return;
    }

    const id = `usr_${crypto.randomUUID()}`;
    const userRole = typeof role === 'string' && role.trim() ? role.trim().toLowerCase() : 'editor';
    const cleanPhone = typeof phone === 'string' && phone.trim() ? normalizePhone(phone) : null;
    const cleanOrgName = typeof orgName === 'string' && orgName.trim() ? orgName.trim() : null;
    const cleanOrgType = typeof orgType === 'string' && orgType.trim() ? orgType.trim() : null;
    const passwordHash = hashPassword(rawPassword);

    const inserted = await sql`
      INSERT INTO users (id, name, email, phone, role, password, "orgName", "orgType")
      VALUES (${id}, ${cleanName}, ${cleanEmail}, ${cleanPhone}, ${userRole}, ${passwordHash}, ${cleanOrgName}, ${cleanOrgType})
      RETURNING id, name, email, phone, role, "orgName", "orgType", "createdAt"
    `;

    res.status(201).json({
      success: true,
      message: 'Staff user created successfully',
      user: sanitizeUser(inserted[0]),
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'A user with this email already exists' });
      return;
    }
    console.error('Error creating user:', err);
    res.status(500).json({ success: false, message: (err as Error).message || 'Server error' });
  }
};

export const updateUserController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, email, phone, role, password, orgName, orgType } = req.body;

    const existing = await sql`
      SELECT id, name, email, phone, role, "orgName", "orgType", "createdAt"
      FROM users
      WHERE id = ${id}
    `;
    if (existing.length === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : null;
    const cleanEmail = email !== undefined ? normalizeEmail(email) : null;
    if (cleanEmail !== null && !isValidEmail(cleanEmail)) {
      res.status(400).json({ success: false, message: 'Please provide a valid email address' });
      return;
    }
    const cleanPhone = phone !== undefined ? (phone ? normalizePhone(phone) : null) : undefined;
    const cleanRole = typeof role === 'string' && role.trim() ? role.trim().toLowerCase() : null;
    const cleanOrgName = orgName !== undefined ? (orgName ? String(orgName).trim() : null) : undefined;
    const cleanOrgType = orgType !== undefined ? (orgType ? String(orgType).trim() : null) : undefined;
    const newPasswordHash =
      typeof password === 'string' && password.trim() ? hashPassword(password) : null;

    const updated = await sql`
      UPDATE users
      SET name = COALESCE(${cleanName}, name),
          email = COALESCE(${cleanEmail}, email),
          phone = ${cleanPhone !== undefined ? cleanPhone : existing[0].phone},
          role = COALESCE(${cleanRole}, role),
          "orgName" = ${cleanOrgName !== undefined ? cleanOrgName : existing[0].orgName},
          "orgType" = ${cleanOrgType !== undefined ? cleanOrgType : existing[0].orgType},
          password = COALESCE(${newPasswordHash}, password)
      WHERE id = ${id}
      RETURNING id, name, email, phone, role, "orgName", "orgType", "createdAt"
    `;

    res.json({
      success: true,
      message: 'User updated successfully',
      user: sanitizeUser(updated[0]),
    });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'A user with this email already exists' });
      return;
    }
    console.error('Error updating user:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const deleteUserController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const result = await sql`DELETE FROM users WHERE id = ${id} RETURNING id`;

    if (result.length === 0) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({ success: true, message: 'User deleted successfully' });
  } catch (err) {
    console.error('Error deleting user:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
