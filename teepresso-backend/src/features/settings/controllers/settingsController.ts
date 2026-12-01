import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { isStaffRole } from '../../../config/auth.js';

const PUBLIC_SETTING_KEYS = new Set([
  'storefrontMode',
  'upiVpa',
  'payeeName',
  'festiveRecommendationProductId',
  'contactPhone',
  'featuredProductIds',
  'sizeCategories',
  'storefrontHero',
  'heroBanner',
  'announcement',
  'brandTagline',
  'gstRate',
  'shippingConfig',
  'contactInfo',
  'footerConfig',
  'festiveBanner'
]);

const buildSettingsMap = (rows: any[]) => {
  const settingsMap: Record<string, any> = {};
  rows.forEach((s: any) => {
    let val = s.value;
    if (typeof val === 'string') {
      try { val = JSON.parse(val); } catch (e) {}
    }
    settingsMap[s.key] = val;
  });
  return settingsMap;
};

export const getSettingsController = async (req: Request, res: Response): Promise<void> => {
  try {
    const rows = await sql`SELECT * FROM settings`;
    const fullMap = buildSettingsMap(rows);

    if (req.user && isStaffRole(req.user.role)) {
      res.json({ success: true, settings: fullMap, raw: rows });
      return;
    }

    const publicMap: Record<string, any> = {};
    Object.keys(fullMap).forEach((k) => {
      if (PUBLIC_SETTING_KEYS.has(k)) {
        publicMap[k] = fullMap[k];
      }
    });

    res.json({ success: true, settings: publicMap });
  } catch (err) {
    console.error('Error fetching settings:', err);
    res.status(500).json({ success: false, message: 'Server error fetching settings' });
  }
};

export const updateSettingController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { key, value } = req.body;
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanKey) {
      res.status(400).json({ success: false, message: 'Setting key is required' });
      return;
    }

    if (cleanKey === 'internal_notes' && req.user?.role !== 'admin') {
      res.status(403).json({ success: false, message: 'Only admin can update internal notes' });
      return;
    }

    const id = `set_${cleanKey}`;
    const valueJson = JSON.stringify(value ?? null);

    await sql`
      INSERT INTO settings (id, key, value)
      VALUES (${id}, ${cleanKey}, ${valueJson}::jsonb)
      ON CONFLICT (key) DO UPDATE SET
        value = EXCLUDED.value
    `;

    const rows = await sql`SELECT * FROM settings`;
    const settingsMap = buildSettingsMap(rows);

    res.json({ success: true, message: `Setting '${cleanKey}' updated successfully`, settings: settingsMap });
  } catch (err) {
    console.error('Error updating setting:', err);
    res.status(500).json({ success: false, message: (err as Error).message || 'Server error' });
  }
};

export const updateSettingsController = updateSettingController;
