import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { processImageUpload, ValidationError } from '../../../config/storageService.js';

export const getCategoriesController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const categories = await sql`SELECT * FROM categories ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, categories });
  } catch (err) {
    console.error('Error fetching categories:', err);
    res.status(500).json({ success: false, message: 'Server error fetching categories' });
  }
};

export const createCategoryController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, slug, image, description, displayOrder } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ success: false, message: 'Category name is required' });
      return;
    }

    const cleanName = name.trim();
    const catSlug =
      typeof slug === 'string' && slug.trim()
        ? slug.trim()
        : cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const id = `cat_${crypto.randomUUID()}`;

    const existing = await sql`SELECT id FROM categories WHERE slug = ${catSlug} OR name = ${cleanName}`;
    if (existing.length > 0) {
      res.status(409).json({ success: false, message: `Category '${cleanName}' already exists` });
      return;
    }

    const gcsImageUrl = image ? await processImageUpload(image, 'categories', `cat_${catSlug}`) : '';
    const orderVal = Number.isFinite(Number(displayOrder)) ? Number(displayOrder) : 0;

    const inserted = await sql`
      INSERT INTO categories (id, name, slug, image, description, "displayOrder")
      VALUES (${id}, ${cleanName}, ${catSlug}, ${gcsImageUrl}, ${description || ''}, ${orderVal})
      RETURNING *
    `;

    res.status(201).json({ success: true, category: inserted[0] });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Category already exists' });
      return;
    }
    console.error('Error creating category:', err);
    res.status(500).json({ success: false, message: err.message || 'Server error' });
  }
};

export const updateCategoryController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name, slug, image, description, displayOrder } = req.body;

    const existing = await sql`SELECT * FROM categories WHERE id = ${String(id)}`;
    if (existing.length === 0) {
      res.status(404).json({ success: false, message: 'Category not found' });
      return;
    }

    let gcsImageUrl: string | null = null;
    if (image !== undefined) {
      gcsImageUrl = image ? await processImageUpload(image, 'categories', `cat_${String(id)}`) : '';
    }

    const orderVal = displayOrder !== undefined && Number.isFinite(Number(displayOrder))
      ? Number(displayOrder)
      : null;

    const updated = await sql`
      UPDATE categories
      SET name = COALESCE(${name}, name),
          slug = COALESCE(${slug}, slug),
          image = COALESCE(${gcsImageUrl}, image),
          description = COALESCE(${description}, description),
          "displayOrder" = COALESCE(${orderVal}, "displayOrder")
      WHERE id = ${String(id)}
      RETURNING *
    `;

    res.json({ success: true, category: updated[0] });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    if (err?.code === '23505') {
      res.status(409).json({ success: false, message: 'Category name or slug already exists' });
      return;
    }
    console.error('Error updating category:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const deleteCategoryController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const result = await sql`DELETE FROM categories WHERE id = ${String(id)} RETURNING id`;

    if (result.length === 0) {
      res.status(404).json({ success: false, message: 'Category not found' });
      return;
    }

    res.json({ success: true, message: 'Category deleted successfully' });
  } catch (err) {
    console.error('Error deleting category:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const reorderCategoriesController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      res.status(400).json({ success: false, message: 'orderedIds array is required' });
      return;
    }

    if (orderedIds.length > 0) {
      await sql.transaction(
        orderedIds.map((itemId: string, index: number) =>
          sql`UPDATE categories SET "displayOrder" = ${index} WHERE id = ${String(itemId)}`
        )
      );
    }

    const categories = await sql`SELECT * FROM categories ORDER BY "displayOrder" ASC, "createdAt" ASC`;
    res.json({ success: true, categories });
  } catch (err) {
    console.error('Error reordering categories:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
