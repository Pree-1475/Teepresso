import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';

export const getColorsController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const colors = await sql`SELECT * FROM colors ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, colors });
  } catch (err) {
    console.error('Error fetching colors:', err);
    res.status(500).json({ success: false, message: 'Server error fetching colors' });
  }
};

export const createColorController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, hex, displayOrder } = req.body;
    if (!name || !hex || typeof name !== 'string' || typeof hex !== 'string') {
      res.status(400).json({ success: false, message: 'Color name and hex code are required' });
      return;
    }

    const cleanName = name.trim();
    const cleanHex = hex.trim().toLowerCase();
    const id = `col_${crypto.randomUUID()}`;

    const existing = await sql`SELECT id FROM colors WHERE hex = ${cleanHex} OR name = ${cleanName}`;
    if (existing.length > 0) {
      res.status(409).json({ success: false, message: `Color '${cleanName}' (${cleanHex}) already exists` });
      return;
    }

    const orderVal = Number.isFinite(Number(displayOrder)) ? Number(displayOrder) : 0;

    const inserted = await sql`
      INSERT INTO colors (id, name, hex, "displayOrder")
      VALUES (${id}, ${cleanName}, ${cleanHex}, ${orderVal})
      RETURNING *
    `;

    res.status(201).json({ success: true, color: inserted[0] });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Color already exists' });
      return;
    }
    console.error('Error creating color:', err);
    res.status(500).json({ success: false, message: err.message || 'Server error' });
  }
};

export const updateColorController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, hex, displayOrder } = req.body;

    const existing = await sql`SELECT * FROM colors WHERE id = ${String(id)}`;
    if (existing.length === 0) {
      res.status(404).json({ success: false, message: 'Color not found' });
      return;
    }

    const cleanHex = hex ? String(hex).trim().toLowerCase() : existing[0].hex;
    const orderVal = displayOrder !== undefined && Number.isFinite(Number(displayOrder))
      ? Number(displayOrder)
      : null;

    const updated = await sql`
      UPDATE colors
      SET name = COALESCE(${name}, name),
          hex = ${cleanHex},
          "displayOrder" = COALESCE(${orderVal}, "displayOrder")
      WHERE id = ${String(id)}
      RETURNING *
    `;

    res.json({ success: true, color: updated[0] });
  } catch (err: any) {
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Color hex already exists' });
      return;
    }
    console.error('Error updating color:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const deleteColorController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;

    const color = await sql`SELECT * FROM colors WHERE id = ${String(id)}`;
    if (color.length === 0) {
      res.status(404).json({ success: false, message: 'Color not found' });
      return;
    }

    const hex = String(color[0].hex);
    const name = String(color[0].name);

    const result = await sql`DELETE FROM colors WHERE id = ${String(id)} RETURNING id`;

    if (result.length > 0) {
      try {
        await sql`
          UPDATE products
          SET colors = (
            SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
            FROM jsonb_array_elements_text(colors) elem
            WHERE elem <> ${hex} AND elem <> ${name}
          )
          WHERE colors IS NOT NULL
            AND jsonb_typeof(colors) = 'array'
            AND (colors @> jsonb_build_array(${hex}::text) OR colors @> jsonb_build_array(${name}::text))
        `;
      } catch (cascadeErr) {
        console.error('Error cascading color deletion to products:', cascadeErr);
      }
    }

    res.json({ success: true, message: 'Color deleted successfully' });
  } catch (err) {
    console.error('Error deleting color:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const reorderColorsController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({ success: false, message: 'orderedIds array is required' });
      return;
    }

    if (orderedIds.length > 0) {
      await sql.transaction(
        orderedIds.map((itemId: string, index: number) =>
          sql`UPDATE colors SET "displayOrder" = ${index} WHERE id = ${String(itemId)}`
        )
      );
    }

    const colors = await sql`SELECT * FROM colors ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, colors });
  } catch (err) {
    console.error('Error reordering colors:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
