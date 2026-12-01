import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { processImageUpload, ValidationError } from '../../../config/storageService.js';

export const getPatternsController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const patterns = await sql`SELECT * FROM patterns ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, patterns });
  } catch (err) {
    console.error('Error fetching patterns:', err);
    res.status(500).json({ success: false, message: 'Server error fetching patterns' });
  }
};

export const createPatternController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, image, displayOrder } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ success: false, message: 'Pattern name is required' });
      return;
    }

    const cleanName = name.trim();
    const id = `pat_${crypto.randomUUID()}`;

    const existing = await sql`SELECT id FROM patterns WHERE name = ${cleanName}`;
    if (existing.length > 0) {
      res.status(409).json({ success: false, message: `Pattern '${cleanName}' already exists` });
      return;
    }

    const gcsImageUrl = image ? await processImageUpload(image, 'patterns', `pat_${id}`) : null;
    const orderVal = Number.isFinite(Number(displayOrder)) ? Number(displayOrder) : 0;

    const inserted = await sql`
      INSERT INTO patterns (id, name, image, "displayOrder")
      VALUES (${id}, ${cleanName}, ${gcsImageUrl}, ${orderVal})
      RETURNING *
    `;

    res.status(201).json({ success: true, pattern: inserted[0] });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Pattern already exists' });
      return;
    }
    console.error('Error creating pattern:', err);
    res.status(500).json({ success: false, message: err.message || 'Server error' });
  }
};

export const updatePatternController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, image, displayOrder } = req.body;

    const existing = await sql`SELECT * FROM patterns WHERE id = ${String(id)}`;
    if (existing.length === 0) {
      res.status(404).json({ success: false, message: 'Pattern not found' });
      return;
    }

    let gcsImageUrl: string | null = null;
    if (image !== undefined) {
      gcsImageUrl = image ? await processImageUpload(image, 'patterns', `pat_${String(id)}`) : '';
    }

    const orderVal = displayOrder !== undefined && Number.isFinite(Number(displayOrder))
      ? Number(displayOrder)
      : null;

    const updated = await sql`
      UPDATE patterns
      SET name = COALESCE(${name}, name),
          image = COALESCE(${gcsImageUrl}, image),
          "displayOrder" = COALESCE(${orderVal}, "displayOrder")
      WHERE id = ${String(id)}
      RETURNING *
    `;

    res.json({ success: true, pattern: updated[0] });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Pattern name already exists' });
      return;
    }
    console.error('Error updating pattern:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const deletePatternController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;

    const pattern = await sql`SELECT * FROM patterns WHERE id = ${String(id)}`;
    if (pattern.length === 0) {
      res.status(404).json({ success: false, message: 'Pattern not found' });
      return;
    }

    const name = String(pattern[0].name);
    const result = await sql`DELETE FROM patterns WHERE id = ${String(id)} RETURNING id`;

    if (result.length > 0) {
      try {
        await sql`
          UPDATE products
          SET patterns = (
            SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
            FROM jsonb_array_elements_text(patterns) elem
            WHERE elem <> ${name}
          )
          WHERE patterns IS NOT NULL
            AND jsonb_typeof(patterns) = 'array'
            AND patterns @> jsonb_build_array(${name}::text)
        `;
      } catch (cascadeErr) {
        console.error('Error cascading pattern deletion to products:', cascadeErr);
      }
    }

    res.json({ success: true, message: 'Pattern deleted successfully' });
  } catch (err) {
    console.error('Error deleting pattern:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const reorderPatternsController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({ success: false, message: 'orderedIds array is required' });
      return;
    }

    if (orderedIds.length > 0) {
      await sql.transaction(
        orderedIds.map((itemId: string, index: number) =>
          sql`UPDATE patterns SET "displayOrder" = ${index} WHERE id = ${String(itemId)}`
        )
      );
    }

    const patterns = await sql`SELECT * FROM patterns ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, patterns });
  } catch (err) {
    console.error('Error reordering patterns:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
