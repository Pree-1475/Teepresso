import crypto from 'crypto';
import { sql } from '../../../config/db.js';
import { processImageUpload, processVoiceNoteUpload, ValidationError } from '../../../config/storageService.js';
import { productsDatabase } from '../../products/models/productModel.js';
import { DEFAULT_COMBOS } from '../../combos/models/comboModel.js';

export const parseJsonField = <T>(val: unknown, fallback: T): T => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
};

export const normalizePhoneCompact = (phone: unknown): string =>
  typeof phone === 'string' ? phone.trim().replace(/[\s\-()]+/g, '') : '';

export const formatOrderRow = (order: any) => ({
  ...order,
  isUrgent: Boolean(order.isUrgent),
  hasWatermark: Boolean(order.hasWatermark),
  whatsappNotificationSent: Boolean(order.whatsappNotificationSent),
  items: parseJsonField<any[]>(order.items, []),
  dispatchDetails: parseJsonField<Record<string, any>>(order.dispatchDetails, {}),
  paymentDetails: parseJsonField<Record<string, any> | null>(order.paymentDetails, null),
});

interface CatalogPricingEntry {
  id: string;
  startingPrice: number;
  tiers?: unknown;
  applyVolumeDiscount?: boolean;
}

export const resolveAuthoritativeUnitPrice = (
  product: CatalogPricingEntry,
  qty: number
): number => {
  const tiersRaw = parseJsonField<Array<{ minQty: number; price: number }>>(product.tiers, []);
  if (Array.isArray(tiersRaw) && tiersRaw.length > 0) {
    const validTiers = tiersRaw
      .map((t) => ({ minQty: Number(t.minQty || 0), price: Number(t.price || 0) }))
      .filter((t) => Number.isFinite(t.price) && t.price > 0)
      .sort((a, b) => a.minQty - b.minQty);

    if (validTiers.length > 0) {
      let matched = validTiers[0];
      for (const tier of validTiers) {
        if (qty >= tier.minQty) {
          matched = tier;
        }
      }
      return Math.round(matched.price);
    }
  }

  return Math.round(Number(product.startingPrice || 0));
};

export const processOrderItemsAssets = async (items: any[], voicePrefix: string): Promise<any[]> => {
  return Promise.all(
    items.map(async (rawItem: any) => {
      const item = { ...rawItem };
      if (item.placements && typeof item.placements === 'object') {
        const updatedPlacements: Record<string, any> = { ...item.placements };
        for (const key of Object.keys(updatedPlacements)) {
          const placement = updatedPlacements[key];
          if (placement && placement.previewUrl) {
            updatedPlacements[key] = {
              ...placement,
              previewUrl: await processImageUpload(placement.previewUrl, 'mockups', 'ord'),
            };
          }
        }
        item.placements = updatedPlacements;
      }

      if (item.voiceNote) {
        item.voiceNote = await processVoiceNoteUpload(item.voiceNote, voicePrefix);
      }
      if (item.artwork && typeof item.artwork === 'object' && item.artwork.voiceNote) {
        item.artwork = {
          ...item.artwork,
          voiceNote: await processVoiceNoteUpload(item.artwork.voiceNote, voicePrefix),
        };
      }

      return item;
    })
  );
};

async function loadCatalogPricingMap(): Promise<Map<string, CatalogPricingEntry>> {
  const catalogMap = new Map<string, CatalogPricingEntry>();

  for (const p of productsDatabase) {
    catalogMap.set(p.id, {
      id: p.id,
      startingPrice: p.startingPrice,
      tiers: p.tiers,
      applyVolumeDiscount: p.applyVolumeDiscount,
    });
  }

  for (const c of DEFAULT_COMBOS) {
    catalogMap.set(c.id, {
      id: c.id,
      startingPrice: Number(c.comboPrice || 0),
    });
  }

  try {
    const dbProducts = await sql`SELECT id, "startingPrice", tiers, "applyVolumeDiscount" FROM products`;
    for (const p of dbProducts) {
      catalogMap.set(p.id, {
        id: p.id,
        startingPrice: Number(p.startingPrice || 0),
        tiers: p.tiers,
        applyVolumeDiscount: Boolean(p.applyVolumeDiscount),
      });
    }
  } catch (catalogErr) {
    console.warn('⚠️ Falling back to static product catalog for order price lookup:', catalogErr);
  }

  try {
    const dbCombos = await sql`SELECT id, "comboPrice" FROM combos WHERE "isActive" = true`;
    for (const c of dbCombos) {
      catalogMap.set(c.id, {
        id: c.id,
        startingPrice: Number(c.comboPrice || 0),
      });
    }
  } catch (comboErr) {
    console.warn('⚠️ Falling back to default combos for order price lookup:', comboErr);
  }

  return catalogMap;
}

export interface PreparedOnlineOrder {
  id: string;
  orderId: string;
  userId: string | null;
  customerName: string;
  email: string;
  phone: string;
  orgName: string;
  orgType: string;
  productName: string;
  category: string;
  totalPieces: number;
  subtotal: number;
  urgentSurcharge: number;
  totalAmount: number;
  orderDate: string;
  estimatedDelivery: string;
  isUrgent: boolean;
  deliveryAddress: string | null;
  approvalToken: string;
  notes: string;
  items: any[];
  voiceNoteUrl: string | null;
  voiceNoteDuration: number | null;
  dispatchDetailsObj: Record<string, any>;
}

/**
 * Validates online order items against authoritative server catalog prices (never trusts client unitPrice),
 * uploads embedded artwork/voice assets, and prepares the database record fields.
 */
export async function prepareAuthoritativeOnlineOrder(
  body: any,
  user?: { id?: string; name?: string; email?: string; phone?: string | null }
): Promise<PreparedOnlineOrder> {
  const {
    customerName,
    email,
    phone,
    orgName,
    orgType,
    productName,
    category,
    isUrgent,
    deliveryAddress,
    notes,
    voiceNote,
    voiceNoteDuration,
    items: rawItems,
  } = body || {};

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new ValidationError('Order must include at least one item', 400);
  }

  const catalogMap = await loadCatalogPricingMap();

  let computedTotalPieces = 0;
  let subtotal = 0;
  const pricedItems: any[] = [];

  for (const rawItem of rawItems) {
    const qty = Number(rawItem?.totalPieces ?? rawItem?.quantity ?? 0);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isInteger(qty) || qty > 100000) {
      throw new ValidationError('Each order item must have a valid positive integer quantity', 400);
    }

    const lookupId = rawItem?.productId || rawItem?.id;
    const catalogEntry = lookupId ? catalogMap.get(String(lookupId)) : undefined;

    // never fall back to client-supplied unitPrice; reject unknown or unpriced products
    if (!catalogEntry) {
      throw new ValidationError(
        `Unknown or unavailable product '${rawItem?.productName || lookupId || 'unknown'}'`,
        400
      );
    }

    const authoritativeUnitPrice = resolveAuthoritativeUnitPrice(catalogEntry, qty);
    if (!Number.isFinite(authoritativeUnitPrice) || authoritativeUnitPrice <= 0) {
      throw new ValidationError(
        `Invalid server pricing configured for '${rawItem?.productName || catalogEntry.id}'`,
        400
      );
    }

    const authoritativeLineTotal = Math.round(authoritativeUnitPrice * qty);
    computedTotalPieces += qty;
    subtotal += authoritativeLineTotal;

    pricedItems.push({
      ...rawItem,
      productId: catalogEntry.id,
      totalPieces: qty,
      quantity: qty,
      unitPrice: authoritativeUnitPrice,
      totalPrice: authoritativeLineTotal,
    });
  }

  if (subtotal <= 0) {
    throw new ValidationError('Order subtotal must be greater than zero', 400);
  }

  const processedItems = await processOrderItemsAssets(pricedItems, 'online_item');

  let finalVoiceNoteUrl: string | null = null;
  if (voiceNote) {
    finalVoiceNoteUrl = await processVoiceNoteUpload(voiceNote, 'online');
  }

  const urgentFlag = Boolean(isUrgent);
  const urgentSurcharge = urgentFlag ? Math.round(subtotal * 0.2) : 0;
  const authoritativeTotalAmount = subtotal + urgentSurcharge;

  const orderId = `TP-${new Date().getFullYear()}-${crypto.randomInt(1000, 10000)}`;
  const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const deliveryDate = new Date();
  deliveryDate.setDate(deliveryDate.getDate() + (urgentFlag ? 4 : 7));
  const deliveryStr = deliveryDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  const finalCustomerName =
    typeof customerName === 'string' && customerName.trim()
      ? customerName.trim()
      : user?.name || 'Online Customer';
  const finalEmail =
    typeof email === 'string' && email.trim()
      ? email.trim().toLowerCase()
      : (user?.email || '').trim().toLowerCase();
  const finalPhone =
    typeof phone === 'string' && phone.trim()
      ? phone.trim()
      : user?.phone || '';

  return {
    id: `ord_${crypto.randomUUID()}`,
    orderId,
    userId: user?.id || null,
    customerName: finalCustomerName,
    email: finalEmail,
    phone: finalPhone,
    orgName: typeof orgName === 'string' && orgName.trim() ? orgName.trim() : 'Individual / Society',
    orgType: typeof orgType === 'string' && orgType.trim() ? orgType.trim() : 'Online Order',
    productName:
      typeof productName === 'string' && productName.trim()
        ? productName.trim()
        : processedItems[0]?.productName || 'Custom Group Order',
    category:
      typeof category === 'string' && category.trim()
        ? category.trim()
        : processedItems[0]?.category || 'General',
    totalPieces: computedTotalPieces,
    subtotal,
    urgentSurcharge,
    totalAmount: authoritativeTotalAmount,
    orderDate: dateStr,
    estimatedDelivery: deliveryStr,
    isUrgent: urgentFlag,
    deliveryAddress: typeof deliveryAddress === 'string' && deliveryAddress.trim() ? deliveryAddress.trim() : null,
    approvalToken: crypto.randomBytes(24).toString('hex'),
    notes: typeof notes === 'string' && notes.trim() ? notes.trim() : 'Online Order',
    items: processedItems,
    voiceNoteUrl: finalVoiceNoteUrl,
    voiceNoteDuration: voiceNoteDuration ? Number(voiceNoteDuration) : null,
    dispatchDetailsObj: {
      pieceCountVerified: false,
      qualityPassed: false,
      shippingLabelGenerated: false,
      invoiceGenerated: false,
      shippingPartner: '',
      trackingNumber: '',
    },
  };
}
