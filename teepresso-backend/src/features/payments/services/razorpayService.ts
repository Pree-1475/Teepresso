import crypto from 'crypto';
import { timingSafeEqualStrings } from '../../../config/auth.js';
import { ValidationError } from '../../../config/storageService.js';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';
const REQUEST_TIMEOUT_MS = 15000;

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
  created_at: number;
}

export interface RazorpayPaymentResponse {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: string;
  order_id: string | null;
  method?: string;
  captured?: boolean;
  email?: string;
  contact?: string;
  error_code?: string | null;
  error_description?: string | null;
  created_at: number;
}

export function getRazorpayPublicKeyId(): string {
  return process.env.RAZORPAY_KEY_ID?.trim() || '';
}

function getRazorpayCredentials(): { keyId: string; keySecret: string; authHeader: string } {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';

  if (!keyId || !keySecret) {
    throw new ValidationError('Online payments are not configured on the server yet.', 503);
  }

  const encoded = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  return {
    keyId,
    keySecret,
    authHeader: `Basic ${encoded}`,
  };
}

async function callRazorpayApi<T>(path: string, init: RequestInit): Promise<T> {
  const { authHeader } = getRazorpayCredentials();

  const res = await fetch(`${RAZORPAY_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const payload = await res.json().catch(() => ({})) as any;
  if (!res.ok) {
    const gatewayMsg = payload?.error?.description || payload?.error?.reason || `Gateway HTTP ${res.status}`;
    console.error(`Razorpay API error on ${path}:`, res.status, payload?.error?.code || gatewayMsg);
    throw new ValidationError(`Payment gateway error: ${gatewayMsg}`, res.status >= 500 ? 502 : 400);
  }

  return payload as T;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResponse> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise < 100) {
    throw new ValidationError('Order amount must be at least ₹1 (100 paise) for online payment.', 400);
  }

  return callRazorpayApi<RazorpayOrderResponse>('/orders', {
    method: 'POST',
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      notes: params.notes || {},
    }),
  });
}

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPaymentResponse> {
  const cleanId = paymentId.trim();
  if (!/^pay_[A-Za-z0-9]+$/.test(cleanId)) {
    throw new ValidationError('Invalid Razorpay payment ID format', 400);
  }

  return callRazorpayApi<RazorpayPaymentResponse>(`/payments/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
  });
}

export async function captureRazorpayPayment(
  paymentId: string,
  amountPaise: number
): Promise<RazorpayPaymentResponse> {
  const cleanId = paymentId.trim();
  return callRazorpayApi<RazorpayPaymentResponse>(`/payments/${encodeURIComponent(cleanId)}/capture`, {
    method: 'POST',
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
    }),
  });
}

export function verifyCheckoutSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): boolean {
  const { keySecret } = getRazorpayCredentials();
  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(payload)
    .digest('hex');

  return timingSafeEqualStrings(expectedSig, params.razorpaySignature.trim());
}

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '';
  if (!webhookSecret) {
    throw new ValidationError('Razorpay webhook secret is not configured.', 503);
  }

  const expectedSig = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  return timingSafeEqualStrings(expectedSig, signatureHeader.trim());
}
