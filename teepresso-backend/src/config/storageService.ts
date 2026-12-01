import crypto from 'crypto';
import { Storage } from '@google-cloud/storage';
import sharp from 'sharp';

const BUCKET_NAME = process.env.GCS_BUCKET_NAME || 'teepresso';

// Initialize Google Cloud Storage client with Application Default Credentials (ADC)
const storage = new Storage();
const bucket = storage.bucket(BUCKET_NAME);

export class ValidationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode: number = 400) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
  }
}

const DATA_URI_REGEX = /^data:([A-Za-z0-9_\-\.\/+]+)(?:;[^;,]+)*;base64,(.+)$/;

const ALLOWED_AUDIO_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/x-m4a',
];

/**
 * Optimizes an image buffer using Sharp:
 * - Resizes images larger than maxDimension (default 1600px) while maintaining aspect ratio
 * - Converts raster images (PNG, JPEG, WEBP) to WebP format with 80% quality compression
 * - Bypasses PDFs, SVGs, and Audio files safely
 */
export const optimizeImage = async (
  buffer: Buffer,
  mimeType: string = 'image/png'
): Promise<{ optimizedBuffer: Buffer; finalMimeType: string; extension: string }> => {
  const lowerMime = mimeType.toLowerCase();

  if (lowerMime.includes('pdf') || lowerMime.includes('svg+xml') || lowerMime.startsWith('audio/')) {
    let ext = 'bin';
    if (lowerMime.includes('pdf')) ext = 'pdf';
    else if (lowerMime.includes('svg')) ext = 'svg';
    else if (lowerMime.includes('webm')) ext = 'webm';
    else if (lowerMime.includes('mp4') || lowerMime.includes('m4a')) ext = 'mp4';
    else if (lowerMime.includes('ogg')) ext = 'ogg';
    else if (lowerMime.includes('wav')) ext = 'wav';
    else if (lowerMime.includes('mpeg') || lowerMime.includes('mp3')) ext = 'mp3';
    else if (lowerMime.includes('aac')) ext = 'aac';
    else if (lowerMime.startsWith('audio/')) ext = lowerMime.split('/')[1]?.split(';')[0] || 'audio';

    return { optimizedBuffer: buffer, finalMimeType: mimeType, extension: ext };
  }

  try {
    const optimizedBuffer = await sharp(buffer)
      .resize(1600, 1600, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();

    return {
      optimizedBuffer,
      finalMimeType: 'image/webp',
      extension: 'webp',
    };
  } catch (err) {
    console.warn('⚠️ Image optimization skipped (fallback to original buffer):', err);
    return {
      optimizedBuffer: buffer,
      finalMimeType: mimeType,
      extension: lowerMime.split('/')[1]?.split('+')[0] || 'png',
    };
  }
};

/**
 * Upload a Buffer directly to Google Cloud Storage bucket
 */
export const uploadToGCS = async (
  fileBuffer: Buffer,
  destinationFileName: string,
  mimeType: string = 'image/png'
): Promise<string> => {
  try {
    const { optimizedBuffer, finalMimeType, extension } = await optimizeImage(fileBuffer, mimeType);

    let targetFileName = destinationFileName;
    if (extension !== 'bin' && !targetFileName.endsWith(`.${extension}`)) {
      targetFileName = targetFileName.replace(/\.[^/.]+$/, '') + `.${extension}`;
    }

    const file = bucket.file(targetFileName);

    await file.save(optimizedBuffer, {
      metadata: {
        contentType: finalMimeType,
        cacheControl: 'public, max-age=31536000',
      },
      resumable: false,
    });

    const publicUrl = `https://storage.googleapis.com/${BUCKET_NAME}/${targetFileName}`;
    console.log(`✅ File stored & uploaded to GCS: ${publicUrl}`);
    return publicUrl;
  } catch (error) {
    console.error('❌ GCS Upload Error:', error);
    throw error;
  }
};

/**
 * Upload a Base64 data URI directly to Google Cloud Storage
 */
export const uploadBase64ToGCS = async (
  base64Data: string,
  destinationPath: string
): Promise<string> => {
  if (!base64Data) return '';

  if (base64Data.startsWith('http://') || base64Data.startsWith('https://')) {
    return base64Data;
  }

  const matches = base64Data.match(DATA_URI_REGEX);
  if (!matches || matches.length !== 3) {
    throw new ValidationError('Invalid data URI format. Expected base64-encoded data URI.');
  }

  const mimeType = matches[1];
  const buffer = Buffer.from(matches[2], 'base64');
  if (buffer.length === 0) {
    throw new ValidationError('Uploaded file data cannot be empty.');
  }

  return uploadToGCS(buffer, destinationPath, mimeType);
};

/**
 * Process an optional image/asset string: keep URLs or local paths, validate and upload data URIs to GCS,
 * falling back to the validated data URI only if GCS upload itself fails.
 */
export const processImageUpload = async (
  imageStr: string | undefined,
  pathPrefix: string,
  filePrefix: string = 'asset'
): Promise<string> => {
  if (!imageStr) return '';
  if (
    imageStr.startsWith('http://') ||
    imageStr.startsWith('https://') ||
    imageStr.startsWith('/')
  ) {
    return imageStr;
  }

  try {
    const fileName = `${pathPrefix}/${filePrefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.webp`;
    return await uploadBase64ToGCS(imageStr, fileName);
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    console.error('Failed to upload image to GCS, storing fallback:', err);
    return imageStr;
  }
};

/**
 * Validate, process, and securely upload an audio voice note
 */
export const processVoiceNoteUpload = async (
  voiceNoteData: string | undefined,
  orderIdPrefix: string = 'order'
): Promise<string> => {
  if (!voiceNoteData) return '';
  if (voiceNoteData.startsWith('http://') || voiceNoteData.startsWith('https://')) {
    return voiceNoteData;
  }

  // 1. Validate Base64 Audio data URI format
  const matches = voiceNoteData.match(DATA_URI_REGEX);
  if (!matches || matches.length !== 3) {
    throw new ValidationError('Invalid voice note format. Expected a base64 audio data URI.');
  }

  const mimeType = matches[1].toLowerCase();
  const isAllowedAudio = ALLOWED_AUDIO_TYPES.some(
    (allowed) => mimeType === allowed || mimeType.startsWith(`${allowed};`)
  );
  if (!isAllowedAudio) {
    throw new ValidationError(
      `Unsupported audio format: ${mimeType}. Allowed formats: webm, mp4, ogg, wav, mp3, aac, m4a.`
    );
  }

  // 2. Validate maximum file size (10 MB limit)
  const buffer = Buffer.from(matches[2], 'base64');
  const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
  if (buffer.length === 0) {
    throw new ValidationError('Voice note audio data cannot be empty.');
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new ValidationError('Voice note exceeds 10MB limit.');
  }

  // 3. Generate safe unique filename
  let ext = 'webm';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) ext = 'mp4';
  else if (mimeType.includes('ogg')) ext = 'ogg';
  else if (mimeType.includes('wav')) ext = 'wav';
  else if (mimeType.includes('mpeg') || mimeType.includes('mp3')) ext = 'mp3';
  else if (mimeType.includes('aac')) ext = 'aac';
  else if (mimeType.includes('webm')) ext = 'webm';

  const safeFileName = `voicenotes/${orderIdPrefix}_voice_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;

  try {
    return await uploadToGCS(buffer, safeFileName, mimeType);
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    console.warn('⚠️ GCS voice note upload fallback to base64 data URI:', err);
    return voiceNoteData;
  }
};
