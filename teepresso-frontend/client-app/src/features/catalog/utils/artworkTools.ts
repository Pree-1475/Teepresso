export interface TextArtworkOptions {
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  fontWeight?: 'normal' | 'bold';
}

/**
 * Renders arbitrary single or multi-line text onto a transparent high-DPI PNG data URL
 * so it works identically in the studio preview, cart, backend storage, and production PDF.
 */
export function renderTextToPngDataUrl(options: TextArtworkOptions): string {
  const rawText = (options.text || '').replace(/\r\n/g, '\n');
  const lines = rawText.split('\n');
  const fontSize = Math.max(18, Math.min(180, Number(options.fontSize) || 56));
  const fontFamily = options.fontFamily || 'Inter, system-ui, sans-serif';
  const fontWeight = options.fontWeight || 'bold';
  const color = options.color || '#1F1D1C';

  const scaleFactor = 2; // Crisp 2x retina rasterization
  const padX = Math.round(fontSize * 0.45);
  const padY = Math.round(fontSize * 0.35);
  const lineHeight = Math.round(fontSize * 1.25);

  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) {
    throw new Error('Canvas 2D context unavailable');
  }

  measureCtx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const maxLineWidth = lines.reduce((maxW, line) => {
    const w = measureCtx.measureText(line || ' ').width;
    return Math.max(maxW, w);
  }, 40);

  const logicalW = Math.max(80, Math.ceil(maxLineWidth + padX * 2));
  const logicalH = Math.max(48, Math.ceil(lines.length * lineHeight + padY * 2));

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scaleFactor;
  canvas.height = logicalH * scaleFactor;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.scale(scaleFactor, scaleFactor);
  ctx.clearRect(0, 0, logicalW, logicalH);
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const startY = padY + lineHeight / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, logicalW / 2, startY + idx * lineHeight);
  });

  return canvas.toDataURL('image/png');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image for background removal.'));
    img.src = src;
  });
}

/**
 * Client-side edge-connected background removal using border color sampling + BFS flood-fill
 * with smooth alpha feathering at the subject boundary.
 */
export async function removeImageBackgroundClientSide(
  imageSrc: string,
  tolerance = 38
): Promise<string> {
  const img = await loadImage(imageSrc);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) {
    throw new Error('Image has invalid dimensions.');
  }

  const maxDim = 1400;
  const ratio = Math.min(1, maxDim / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * ratio));
  const ch = Math.max(1, Math.round(h * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  ctx.drawImage(img, 0, 0, cw, ch);
  let imageData: ImageData;
  try {
    imageData = ctx.getImageData(0, 0, cw, ch);
  } catch {
    throw new Error('Image cannot be processed due to browser security restrictions.');
  }

  const data = imageData.data;
  const totalPixels = cw * ch;

  // Sample border pixels (skip already transparent pixels) to estimate dominant background color
  const sampleCoords: Array<[number, number]> = [];
  const stepX = Math.max(1, Math.floor(cw / 24));
  const stepY = Math.max(1, Math.floor(ch / 24));
  for (let x = 0; x < cw; x += stepX) {
    sampleCoords.push([x, 0], [x, ch - 1]);
  }
  for (let y = 0; y < ch; y += stepY) {
    sampleCoords.push([0, y], [cw - 1, y]);
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let opaqueSamples = 0;

  for (const [sx, sy] of sampleCoords) {
    const idx = (sy * cw + sx) * 4;
    if (data[idx + 3] > 200) {
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      opaqueSamples++;
    }
  }

  if (opaqueSamples === 0) {
    throw new Error('This image already has a transparent background.');
  }

  const bgR = rSum / opaqueSamples;
  const bgG = gSum / opaqueSamples;
  const bgB = bSum / opaqueSamples;

  const colorDist = (pixelIdx: number) => {
    const i = pixelIdx * 4;
    const dr = data[i] - bgR;
    const dg = data[i + 1] - bgG;
    const db = data[i + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  const hardCutoff = tolerance;
  const softCutoff = tolerance + 26;

  // BFS flood-fill starting from all 4 image borders so interior matching colors stay intact
  const visited = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (p: number) => {
    if (visited[p]) return;
    const alpha = data[p * 4 + 3];
    if (alpha < 15 || colorDist(p) <= hardCutoff) {
      visited[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < cw; x++) {
    tryEnqueue(x);
    tryEnqueue((ch - 1) * cw + x);
  }
  for (let y = 0; y < ch; y++) {
    tryEnqueue(y * cw);
    tryEnqueue(y * cw + (cw - 1));
  }

  let removedCount = 0;
  while (head < tail) {
    const p = queue[head++];
    data[p * 4 + 3] = 0;
    removedCount++;

    const x = p % cw;
    const y = (p - x) / cw;

    if (x > 0) tryEnqueue(p - 1);
    if (x < cw - 1) tryEnqueue(p + 1);
    if (y > 0) tryEnqueue(p - cw);
    if (y < ch - 1) tryEnqueue(p + cw);
  }

  if (removedCount === 0) {
    throw new Error('No uniform background detected around the edges of this image.');
  }

  // Softly feather 1px boundary pixels adjacent to removed background
  for (let p = 0; p < totalPixels; p++) {
    if (visited[p] || data[p * 4 + 3] === 0) continue;
    const x = p % cw;
    const y = (p - x) / cw;
    const touchesRemoved =
      (x > 0 && visited[p - 1]) ||
      (x < cw - 1 && visited[p + 1]) ||
      (y > 0 && visited[p - cw]) ||
      (y < ch - 1 && visited[p + cw]);
    if (!touchesRemoved) continue;

    const d = colorDist(p);
    if (d < softCutoff) {
      const factor = Math.max(0, Math.min(1, (d - hardCutoff) / (softCutoff - hardCutoff)));
      data[p * 4 + 3] = Math.round(data[p * 4 + 3] * factor);
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL('image/png');
}
