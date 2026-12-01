import { jsPDF } from 'jspdf';

export type GarmentView = 'front' | 'back' | 'left' | 'right';
export type PlacementKey =
  | 'centre_chest'
  | 'left_chest'
  | 'right_chest'
  | 'full_front'
  | 'back'
  | 'left_sleeve'
  | 'right_sleeve';

export interface PlacementRegion {
  view: GarmentView;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  label: string;
}

export const PLACEMENT_REGIONS: Record<string, PlacementRegion> = {
  centre_chest: { view: 'front', xPct: 50, yPct: 41, wPct: 30, hPct: 30, label: 'Centre Chest' },
  left_chest:   { view: 'front', xPct: 62, yPct: 34, wPct: 18, hPct: 18, label: 'Left Chest' },
  right_chest:  { view: 'front', xPct: 38, yPct: 34, wPct: 18, hPct: 18, label: 'Right Chest' },
  full_front:   { view: 'front', xPct: 50, yPct: 48, wPct: 44, hPct: 44, label: 'Full Front' },
  back:         { view: 'back',  xPct: 50, yPct: 44, wPct: 36, hPct: 36, label: 'Back' },
  left_sleeve:  { view: 'left',  xPct: 50, yPct: 36, wPct: 18, hPct: 18, label: 'Left Sleeve' },
  right_sleeve: { view: 'right', xPct: 50, yPct: 36, wPct: 18, hPct: 18, label: 'Right Sleeve' },
};

export const GARMENT_VIEWS: { key: GarmentView; label: string; asset: string }[] = [
  { key: 'front', label: 'Front View',   asset: '/images/products/teepresso/white/tee-white-front.png' },
  { key: 'back',  label: 'Back View',    asset: '/images/products/teepresso/white/tee-white-back.png' },
  { key: 'left',  label: 'Left Sleeve',  asset: '/images/products/teepresso/white/tee-white-left.png' },
  { key: 'right', label: 'Right Sleeve', asset: '/images/products/teepresso/white/tee-white-right.png' },
];

const BRAND_COLOURS: { name: string; hex: string; filter: string }[] = [
  { name: 'White',  hex: '#FFFFFF', filter: 'none' },
  { name: 'Black',  hex: '#1F1D1C', filter: 'brightness(0.2) contrast(1.15)' },
  { name: 'Red',    hex: '#C0392B', filter: 'sepia(1) saturate(5) hue-rotate(320deg) brightness(0.72)' },
  { name: 'Navy',   hex: '#1B2A4A', filter: 'sepia(1) saturate(4.2) hue-rotate(185deg) brightness(0.38)' },
  { name: 'Forest', hex: '#1A4D3E', filter: 'sepia(1) saturate(3.8) hue-rotate(100deg) brightness(0.42)' },
  { name: 'Grey',   hex: '#8A8D8F', filter: 'saturate(0) brightness(0.72)' },
  { name: 'Pink',   hex: '#F4A7B9', filter: 'sepia(0.8) saturate(2.2) hue-rotate(290deg) brightness(0.92)' },
  { name: 'Purple', hex: '#5C2D91', filter: 'sepia(1) saturate(3.5) hue-rotate(225deg) brightness(0.48)' },
];

export function normalizeHexColor(val?: string): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

/**
 * Resolves a garment color name or hex into a normalized #RRGGBB hex string.
 * Falls back to BRAND_COLOURS when only a color name is known.
 */
export function resolveFabricHex(colorName?: string, colorHex?: string): string | null {
  const directHex = normalizeHexColor(colorHex) || normalizeHexColor(colorName);
  if (directHex) return directHex;

  const name = (colorName || '').toLowerCase().trim();
  if (!name || name === 'default' || name === 'white') return null;

  const match = BRAND_COLOURS.find((c) => c.name.toLowerCase() === name);
  return match ? match.hex.toUpperCase() : null;
}

export function getFabricFilter(colorName?: string, colorHex?: string): string {
  const hex = (colorHex || '').toLowerCase().trim();
  const name = (colorName || '').toLowerCase().trim();

  const match = BRAND_COLOURS.find(
    (c) => (hex && c.hex.toLowerCase() === hex) || (name && c.name.toLowerCase() === name)
  );
  if (match) return match.filter;
  if (!name || name === 'default' || name === 'white' || hex === '#ffffff') return 'none';
  return 'none';
}

function drawTintedGarment(
  ctx: CanvasRenderingContext2D,
  garmentImg: HTMLImageElement,
  size: number,
  tintHex: string | null
): void {
  ctx.drawImage(garmentImg, 0, 0, size, size);

  if (!tintHex || tintHex === '#FFFFFF') return;

  // Offscreen alpha-masked multiply tinting (avoids ctx.filter inconsistencies in Safari)
  const tintCanvas = document.createElement('canvas');
  tintCanvas.width = size;
  tintCanvas.height = size;
  const tintCtx = tintCanvas.getContext('2d');
  if (!tintCtx) return;

  tintCtx.drawImage(garmentImg, 0, 0, size, size);
  tintCtx.globalCompositeOperation = 'source-in';
  tintCtx.fillStyle = tintHex;
  tintCtx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(tintCanvas, 0, 0, size, size);
  ctx.restore();
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  const isDataOrBlob = src.startsWith('data:') || src.startsWith('blob:');
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!isDataOrBlob) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = async () => {
      if (isDataOrBlob) {
        reject(new Error('Failed to load inline image source'));
        return;
      }
      // Fallback: try fetching as blob to bypass strict CORS image tainting when possible
      try {
        const res = await fetch(src);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading image`);
        }
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        const retryImg = new Image();
        retryImg.onload = () => {
          URL.revokeObjectURL(objUrl);
          resolve(retryImg);
        };
        retryImg.onerror = (err) => {
          URL.revokeObjectURL(objUrl);
          reject(err);
        };
        retryImg.src = objUrl;
      } catch (err) {
        reject(err);
      }
    };
    img.src = src;
  });
}

export function formatSizesSummary(
  sizes?: Record<string, number> | string[] | string,
  fallbackSize?: string
): string {
  if (sizes && typeof sizes === 'object' && !Array.isArray(sizes)) {
    const entries = Object.entries(sizes).filter(([, qty]) => Number(qty) > 0);
    if (entries.length > 0) {
      return entries.map(([sz, qty]) => `${sz}: ${qty}`).join(', ');
    }
  }
  if (Array.isArray(sizes) && sizes.length > 0) {
    return sizes.join(', ');
  }
  if (typeof sizes === 'string' && sizes.trim()) {
    return sizes.trim();
  }
  return fallbackSize || 'Standard';
}

/**
 * Composites a single garment side (base T-shirt + dynamic hex fabric tint + placed artworks)
 * onto a 900x900 canvas and returns a PNG data URL.
 */
export async function renderGarmentSideToDataUrl(
  view: GarmentView,
  placements: Record<string, any> = {},
  colorName?: string,
  colorHex?: string
): Promise<string> {
  const size = 900;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Warm studio card background
  ctx.fillStyle = '#F7F4F0';
  ctx.fillRect(0, 0, size, size);

  // Subtle border
  ctx.strokeStyle = '#E5DFD7';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // 1. Draw base garment PNG with dynamic offscreen multiply fabric tint
  const viewMeta = GARMENT_VIEWS.find((v) => v.key === view)!;
  const garmentImg = await loadImageElement(viewMeta.asset);
  const tintHex = resolveFabricHex(colorName, colorHex);
  drawTintedGarment(ctx, garmentImg, size, tintHex);

  // 2. Draw all artworks assigned to this view
  for (const [key, placementData] of Object.entries(placements || {})) {
    if (!placementData?.previewUrl) continue;
    const region = PLACEMENT_REGIONS[key];
    if (!region || region.view !== view) continue;

    try {
      const artImg = await loadImageElement(placementData.previewUrl);

      const boxW = (region.wPct / 100) * size;
      const boxH = (region.hPct / 100) * size;
      const offsetX = ((Number(placementData.x) || 0) / 100) * boxW;
      const offsetY = ((Number(placementData.y) || 0) / 100) * boxH;
      const centerX = (region.xPct / 100) * size + offsetX;
      const centerY = (region.yPct / 100) * size + offsetY;
      const scale = Number(placementData.scale) || 1;
      const rotationDeg = Number(placementData.rotation) || 0;

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate((rotationDeg * Math.PI) / 180);
      ctx.scale(scale, scale);

      // Preserve aspect ratio (object-fit: contain) inside boxW x boxH
      const imgAspect =
        (artImg.naturalWidth || artImg.width || 1) /
        (artImg.naturalHeight || artImg.height || 1);
      const boxAspect = boxW / boxH;
      let drawW = boxW;
      let drawH = boxH;
      if (imgAspect > boxAspect) {
        drawH = boxW / imgAspect;
      } else {
        drawW = boxH * imgAspect;
      }

      ctx.drawImage(artImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    } catch (err) {
      console.warn(`Could not render artwork for placement ${key}:`, err);
    }
  }

  return canvas.toDataURL('image/png');
}

export interface PdfOrderMeta {
  orderId: string;
  customerName: string;
  email?: string;
  phone?: string;
  orgName?: string;
  orgType?: string;
  deliveryAddress?: string;
  orderDate?: string;
  estimatedDelivery?: string;
  totalAmount?: number;
  paymentStatus?: string;
  productName: string;
  color?: string;
  colorHex?: string;
  size?: string;
  sizes?: Record<string, number> | string[] | string;
  totalPieces?: number;
  notes?: string;
  placements: Record<string, any>;
}

/**
 * Generates and downloads a production-ready A4 PDF showing all 4 sides
 * of the garment with the customer's placed artwork + full customer & order details.
 */
export async function generateOrderMockupPdf(meta: PdfOrderMeta): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 210mm

  // Header Banner
  doc.setFillColor(72, 39, 25); // #482719 Espresso
  doc.rect(0, 0, pageW, 21, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('TEEPRESSO — PRODUCTION MOCKUP SHEET', 14, 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Order ID: ${meta.orderId}   |   Placed: ${meta.orderDate || '-'}   |   Est. Delivery: ${meta.estimatedDelivery || '-'}`,
    14,
    16.5
  );

  // Two-Column Customer & Order Details Box
  doc.setFillColor(250, 247, 243);
  doc.setDrawColor(230, 223, 215);
  doc.roundedRect(14, 24, pageW - 28, 38, 2, 2, 'FD');

  // Vertical divider inside metadata box
  doc.setDrawColor(225, 217, 208);
  doc.line(pageW / 2 + 2, 27, pageW / 2 + 2, 59);

  // Left Column: Customer Details
  doc.setTextColor(72, 39, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('CUSTOMER DETAILS', 18, 29.5);

  doc.setTextColor(40, 30, 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(`Name: ${meta.customerName || 'N/A'}`, 18, 34.5, { maxWidth: 85 });
  doc.text(`Phone: ${meta.phone || 'N/A'}`, 18, 39, { maxWidth: 85 });
  doc.text(`Email: ${meta.email || 'N/A'}`, 18, 43.5, { maxWidth: 85 });
  doc.text(`Org: ${meta.orgName || 'Individual'} (${meta.orgType || 'Online'})`, 18, 48, { maxWidth: 85 });
  doc.text(`Delivery: ${meta.deliveryAddress || 'N/A'}`, 18, 52.5, { maxWidth: 85 });

  // Right Column: Order Specifications
  const rightX = pageW / 2 + 6;
  doc.setTextColor(72, 39, 25);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('ORDER SPECIFICATIONS', rightX, 29.5);

  const sizeDisplay = formatSizesSummary(meta.sizes, meta.size);
  const colorDisplay = meta.color || meta.colorHex || 'White';
  const amountStr = meta.totalAmount != null ? `Rs. ${Number(meta.totalAmount).toLocaleString('en-IN')}` : '-';

  doc.setTextColor(40, 30, 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(`Product: ${meta.productName}`, rightX, 34.5, { maxWidth: 85 });
  doc.text(`Color: ${colorDisplay}   |   Qty: ${meta.totalPieces || 1} pcs`, rightX, 39, { maxWidth: 85 });
  doc.text(`Amount: ${amountStr}   |   Payment: ${meta.paymentStatus || 'Pending'}`, rightX, 43.5, { maxWidth: 85 });
  doc.text(`Sizes: ${sizeDisplay}`, rightX, 48, { maxWidth: 85 });

  // Render all 4 views in parallel
  const renderedViews = await Promise.all(
    GARMENT_VIEWS.map(async (v) => {
      const dataUrl = await renderGarmentSideToDataUrl(
        v.key,
        meta.placements,
        meta.color,
        meta.colorHex
      );

      // Summarize placements on this view
      const activeOnView = Object.entries(meta.placements || {})
        .filter(([k, p]) => p?.previewUrl && PLACEMENT_REGIONS[k]?.view === v.key)
        .map(([k, p]) => {
          const reg = PLACEMENT_REGIONS[k];
          const pct = Math.round((Number(p.scale) || 1) * 100);
          const rot = Math.round(Number(p.rotation) || 0);
          return `${reg?.label || k} (${pct}%${rot ? `, ${rot}°` : ''})`;
        });

      return {
        ...v,
        dataUrl,
        summary: activeOnView.length > 0 ? activeOnView.join(' • ') : 'No artwork placed',
      };
    })
  );

  // 2x2 Grid Layout
  const cardW = 82;
  const cardH = 82;
  const startX = 14;
  const startY = 66;
  const gapX = 18;
  const gapY = 16;

  renderedViews.forEach((rv, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    doc.addImage(rv.dataUrl, 'PNG', x, y, cardW, cardH);

    // Side Label
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(72, 39, 25);
    doc.text(rv.label.toUpperCase(), x, y + cardH + 5);

    // Placement Details
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(105, 95, 90);
    doc.text(rv.summary, x, y + cardH + 10, { maxWidth: cardW });
  });

  // Footer Notes
  if (meta.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(72, 39, 25);
    doc.text('Production Notes:', 14, 272);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 55, 50);
    doc.text(meta.notes, 14, 277, { maxWidth: pageW - 28 });
  }

  doc.save(`${meta.orderId}_Mockup_AllSides.pdf`);
}

function triggerBlobDownload(blob: Blob, filenameWithExt: string): void {
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filenameWithExt;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
}

/**
 * Downloads a single raw customer artwork image directly.
 */
export async function downloadRawArtwork(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch artwork (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const mime = (blob.type || '').toLowerCase();
  let ext = 'png';
  if (mime.includes('svg')) {
    ext = 'svg';
  } else if (mime.startsWith('image/')) {
    const sub = mime.split('/')[1]?.split(';')[0]?.trim();
    if (sub) ext = sub;
  }
  triggerBlobDownload(blob, `${filename}.${ext}`);
}

/**
 * Downloads a customer audio voice note as a local file via Blob fetch.
 */
export async function downloadAudioFile(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch audio file (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const mime = (blob.type || '').toLowerCase();
  let ext = 'webm';
  if (mime.startsWith('audio/')) {
    const sub = mime.split('/')[1]?.split(';')[0]?.trim();
    if (sub === 'mpeg') ext = 'mp3';
    else if (sub === 'x-wav' || sub === 'wav') ext = 'wav';
    else if (sub) ext = sub;
  }
  triggerBlobDownload(blob, `${filename}.${ext}`);
}
