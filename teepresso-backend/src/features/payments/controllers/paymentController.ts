import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { isStaffRole } from '../../../config/auth.js';
import { ValidationError } from '../../../config/storageService.js';
import {
  formatOrderRow,
  normalizePhoneCompact,
  parseJsonField,
  prepareAuthoritativeOnlineOrder,
} from '../../orders/services/orderPricing.js';
import {
  captureRazorpayPayment,
  createRazorpayOrder,
  fetchRazorpayPayment,
  getRazorpayPublicKeyId,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '../services/razorpayService.js';

function isOrderOwnerOrStaff(req: Request, order: any): boolean {
  if (req.user && isStaffRole(req.user.role)) {
    return true;
  }
  if (!req.user) {
    return false;
  }

  if (req.user.id && order.userId && req.user.id === order.userId) {
    return true;
  }

  const userEmail = typeof req.user.email === 'string' ? req.user.email.trim().toLowerCase() : '';
  const orderEmail = typeof order.email === 'string' ? order.email.trim().toLowerCase() : '';
  if (userEmail && orderEmail && userEmail === orderEmail) {
    return true;
  }

  const userPhone = normalizePhoneCompact(req.user.phone);
  const orderPhone = normalizePhoneCompact(order.phone);
  if (userPhone && orderPhone && userPhone === orderPhone) {
    return true;
  }

  return false;
}

function getOrderDueRupees(order: any): { total: number; existingPaid: number; due: number; details: Record<string, any> } {
  const details = parseJsonField<Record<string, any> | null>(order.paymentDetails, null) || {};
  const total = Math.max(0, Math.round(Number(order.totalAmount || 0)));
  const existingPaid = Math.max(
    0,
    Math.min(total, Math.round(Number(details.paidAmount ?? (order.paymentStatus === 'Paid' ? total : 0))))
  );
  const due = Math.max(0, total - existingPaid);
  return { total, existingPaid, due, details };
}

async function markOrderPaidAtomically(params: {
  order: any;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  method: string;
  paidNowRupees: number;
  source: 'checkout' | 'webhook';
}) {
  const { order, razorpayOrderId, razorpayPaymentId, method, paidNowRupees, source } = params;
  const { total, existingPaid, details } = getOrderDueRupees(order);
  const prevTransactions = Array.isArray(details.transactions) ? details.transactions : [];
  const alreadyRecorded = prevTransactions.some(
    (t: any) => t?.id === razorpayPaymentId || t?.razorpayPaymentId === razorpayPaymentId
  );

  if (alreadyRecorded && order.paymentStatus === 'Paid') {
    return order;
  }

  const effectivePaidNow = alreadyRecorded ? 0 : paidNowRupees;
  const newPaid = Math.min(total, existingPaid + effectivePaidNow);
  const newBalance = Math.max(0, total - newPaid);
  const newStatus = newBalance === 0 && total > 0 ? 'Paid' : newPaid > 0 ? 'Partially Paid' : 'Pending';

  const nextTransactions = alreadyRecorded
    ? prevTransactions
    : [
        ...prevTransactions,
        {
          id: razorpayPaymentId,
          razorpayPaymentId,
          razorpayOrderId,
          amount: effectivePaidNow,
          method: method || 'Razorpay',
          type: newBalance === 0 ? (existingPaid > 0 ? 'balance' : 'full') : 'advance',
          source,
          date: new Date().toISOString(),
        },
      ];

  const nextDetails = {
    ...details,
    provider: 'razorpay',
    method: method || details.method || 'Razorpay',
    transactionId: razorpayPaymentId,
    razorpayOrderId,
    razorpayPaymentId,
    currency: 'INR',
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    paidAmount: newPaid,
    balanceAmount: newBalance,
    totalAmount: total,
    transactions: nextTransactions,
  };

  const updated = await sql`
    UPDATE orders
    SET "paymentStatus" = ${newStatus},
        "paymentDetails" = ${JSON.stringify(nextDetails)}::jsonb,
        "razorpayOrderId" = ${razorpayOrderId}
    WHERE id = ${order.id} AND "paymentStatus" <> 'Paid'
    RETURNING *
  `;

  if (updated.length > 0) {
    return updated[0];
  }

  const latest = await sql`SELECT * FROM orders WHERE id = ${order.id} LIMIT 1`;
  return latest[0] || order;
}

/**
 * GET /api/v1/payments/config
 * Exposes only the public Razorpay Key ID (never the secret).
 */
export const getPaymentConfigController = async (_req: Request, res: Response): Promise<void> => {
  const keyId = getRazorpayPublicKeyId();
  res.json({
    success: true,
    enabled: Boolean(keyId),
    keyId,
    currency: 'INR',
  });
};

/**
 * POST /api/v1/payments/create-order
 * Creates (or resumes) an order in PostgreSQL and creates a corresponding Razorpay order using
 * authoritative server-side catalog pricing.
 */
export const createPaymentOrderController = async (req: Request, res: Response): Promise<void> => {
  try {
    const keyId = getRazorpayPublicKeyId();
    const { existingOrderId } = req.body || {};

    // Retry / complete payment on an existing pending order
    if (typeof existingOrderId === 'string' && existingOrderId.trim()) {
      const lookup = existingOrderId.trim();
      const rows = await sql`
        SELECT * FROM orders WHERE id = ${lookup} OR "orderId" = ${lookup} LIMIT 1
      `;
      if (rows.length === 0) {
        res.status(404).json({ success: false, message: 'Order not found' });
        return;
      }

      const order = rows[0];
      if (!isOrderOwnerOrStaff(req, order)) {
        res.status(403).json({ success: false, message: 'You are not authorized to pay for this order' });
        return;
      }

      if (order.paymentStatus === 'Paid') {
        res.status(400).json({ success: false, message: 'This order has already been paid' });
        return;
      }

      const { total, existingPaid, due, details } = getOrderDueRupees(order);
      if (due <= 0) {
        res.status(400).json({ success: false, message: 'No pending balance left on this order' });
        return;
      }

      const amountPaise = Math.round(due * 100);
      const rpOrder = await createRazorpayOrder({
        amountPaise,
        receipt: order.orderId,
        notes: {
          orderId: order.orderId,
          internalOrderId: order.id,
          customerEmail: order.email || '',
        },
      });

      const nextDetails = {
        ...details,
        provider: 'razorpay',
        razorpayOrderId: rpOrder.id,
        paidAmount: existingPaid,
        balanceAmount: due,
        totalAmount: total,
        currency: 'INR',
        transactions: Array.isArray(details.transactions) ? details.transactions : [],
      };

      const updated = await sql`
        UPDATE orders
        SET "razorpayOrderId" = ${rpOrder.id},
            "paymentDetails" = ${JSON.stringify(nextDetails)}::jsonb
        WHERE id = ${order.id}
        RETURNING *
      `;

      res.json({
        success: true,
        keyId,
        order: formatOrderRow(updated[0] || order),
        razorpayOrder: {
          id: rpOrder.id,
          amount: rpOrder.amount,
          currency: rpOrder.currency,
          receipt: rpOrder.receipt,
        },
      });
      return;
    }

    // Fresh checkout: validate and price everything server-side first
    const prepared = await prepareAuthoritativeOnlineOrder(req.body, req.user);
    const amountPaise = Math.round(prepared.totalAmount * 100);

    const rpOrder = await createRazorpayOrder({
      amountPaise,
      receipt: prepared.orderId,
      notes: {
        orderId: prepared.orderId,
        internalOrderId: prepared.id,
        customerEmail: prepared.email,
      },
    });

    const initialPaymentDetails = {
      provider: 'razorpay',
      method: 'Razorpay',
      razorpayOrderId: rpOrder.id,
      paidAmount: 0,
      balanceAmount: prepared.totalAmount,
      totalAmount: prepared.totalAmount,
      currency: 'INR',
      transactions: [],
    };

    const inserted = await sql`
      INSERT INTO orders (
        id, "orderId", "userId", "customerName", email, phone, "orgName", "orgType",
        "productName", category, "totalPieces", "totalAmount", "orderDate",
        "estimatedDelivery", "currentStage", "isUrgent", "paymentStatus",
        "paymentDetails", "razorpayOrderId", "mockupUrl", "mockupStatus", "softCopyUrl",
        "hasWatermark", "whatsappNotificationSent", "dispatchDetails",
        "deliveryAddress", "approvalToken", notes, items,
        "voiceNoteUrl", "voiceNoteDuration"
      ) VALUES (
        ${prepared.id}, ${prepared.orderId}, ${prepared.userId}, ${prepared.customerName}, ${prepared.email}, ${prepared.phone},
        ${prepared.orgName}, ${prepared.orgType},
        ${prepared.productName}, ${prepared.category},
        ${prepared.totalPieces}, ${prepared.totalAmount}, ${prepared.orderDate},
        ${prepared.estimatedDelivery}, 'Order Placed', ${prepared.isUrgent}, 'Pending',
        ${JSON.stringify(initialPaymentDetails)}::jsonb, ${rpOrder.id},
        'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&q=80&w=250',
        'Pending Editing', ${null}, true, false,
        ${JSON.stringify(prepared.dispatchDetailsObj)}::jsonb,
        ${prepared.deliveryAddress}, ${prepared.approvalToken}, ${prepared.notes},
        ${JSON.stringify(prepared.items)}::jsonb,
        ${prepared.voiceNoteUrl}, ${prepared.voiceNoteDuration}
      )
      RETURNING *
    `;

    res.status(201).json({
      success: true,
      keyId,
      order: formatOrderRow(inserted[0]),
      razorpayOrder: {
        id: rpOrder.id,
        amount: rpOrder.amount,
        currency: rpOrder.currency,
        receipt: rpOrder.receipt,
      },
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error creating Razorpay payment order:', err);
    res.status(500).json({ success: false, message: 'Server error initiating payment' });
  }
};

/**
 * POST /api/v1/payments/verify
 * Verifies Razorpay Checkout signature AND confirms payment status + amount with Razorpay API.
 */
export const verifyPaymentController = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      orderId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body || {};

    if (
      typeof orderId !== 'string' || !orderId.trim() ||
      typeof razorpay_order_id !== 'string' || !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== 'string' || !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== 'string' || !razorpay_signature.trim()
    ) {
      res.status(400).json({ success: false, message: 'Missing required payment verification fields' });
      return;
    }

    const cleanOrderId = orderId.trim();
    const rpOrderId = razorpay_order_id.trim();
    const rpPaymentId = razorpay_payment_id.trim();
    const rpSignature = razorpay_signature.trim();

    const rows = await sql`
      SELECT * FROM orders WHERE id = ${cleanOrderId} OR "orderId" = ${cleanOrderId} LIMIT 1
    `;
    if (rows.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const order = rows[0];
    if (!isOrderOwnerOrStaff(req, order)) {
      res.status(403).json({ success: false, message: 'You are not authorized to verify this order' });
      return;
    }

    const details = parseJsonField<Record<string, any> | null>(order.paymentDetails, null);
    const storedRpOrderId = order.razorpayOrderId || details?.razorpayOrderId;
    if (!storedRpOrderId || storedRpOrderId !== rpOrderId) {
      res.status(400).json({ success: false, message: 'Razorpay order ID does not match this order' });
      return;
    }

    const sigValid = verifyCheckoutSignature({
      razorpayOrderId: rpOrderId,
      razorpayPaymentId: rpPaymentId,
      razorpaySignature: rpSignature,
    });
    if (!sigValid) {
      res.status(400).json({ success: false, message: 'Payment signature verification failed' });
      return;
    }

    // Idempotent fast-path if already verified by webhook or earlier retry
    if (order.paymentStatus === 'Paid' && details?.razorpayPaymentId === rpPaymentId) {
      res.json({
        success: true,
        alreadyPaid: true,
        message: 'Payment verified',
        order: formatOrderRow(order),
      });
      return;
    }

    const { due } = getOrderDueRupees(order);
    const expectedDuePaise = Math.round(due * 100);

    // Fetch live payment record from Razorpay to verify status, order linkage, currency, and exact amount
    let rpPayment = await fetchRazorpayPayment(rpPaymentId);
    if (rpPayment.order_id !== rpOrderId) {
      res.status(400).json({ success: false, message: 'Payment does not belong to this Razorpay order' });
      return;
    }
    if (rpPayment.currency !== 'INR') {
      res.status(400).json({ success: false, message: 'Unsupported payment currency' });
      return;
    }

    if (order.paymentStatus === 'Paid') {
      if (rpPayment.status === 'captured') {
        res.json({
          success: true,
          alreadyPaid: true,
          message: 'Payment verified',
          order: formatOrderRow(order),
        });
        return;
      }
      res.status(400).json({ success: false, message: 'Order is already marked as paid' });
      return;
    }

    if (Number(rpPayment.amount) !== expectedDuePaise) {
      res.status(400).json({ success: false, message: 'Paid amount does not match order total' });
      return;
    }

    if (rpPayment.status === 'authorized') {
      rpPayment = await captureRazorpayPayment(rpPaymentId, expectedDuePaise);
    }

    if (rpPayment.status !== 'captured') {
      res.status(400).json({
        success: false,
        message: `Payment is not captured (current status: ${rpPayment.status})`,
      });
      return;
    }

    const updatedOrder = await markOrderPaidAtomically({
      order,
      razorpayOrderId: rpOrderId,
      razorpayPaymentId: rpPaymentId,
      method: rpPayment.method ? `Razorpay (${rpPayment.method})` : 'Razorpay',
      paidNowRupees: Math.round(Number(rpPayment.amount) / 100),
      source: 'checkout',
    });

    res.json({
      success: true,
      message: 'Payment verified and order confirmed',
      order: formatOrderRow(updatedOrder),
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error verifying Razorpay payment:', err);
    res.status(500).json({ success: false, message: 'Server error verifying payment' });
  }
};

/**
 * POST /api/v1/payments/webhook
 * Must receive raw Buffer body before express.json() so HMAC signature matches exact request bytes.
 */
export const razorpayWebhookController = async (req: Request, res: Response): Promise<void> => {
  try {
    const sigHeader = req.headers['x-razorpay-signature'];
    const signature = typeof sigHeader === 'string' ? sigHeader : '';

    if (!signature || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ success: false, message: 'Missing webhook signature or raw payload' });
      return;
    }

    const valid = verifyWebhookSignature(req.body, signature);
    if (!valid) {
      res.status(400).json({ success: false, message: 'Invalid webhook signature' });
      return;
    }

    const event = JSON.parse(req.body.toString('utf8')) as any;
    const eventName = event?.event;
    const paymentEntity = event?.payload?.payment?.entity;
    const orderEntity = event?.payload?.order?.entity;
    const rpOrderId: string | undefined = paymentEntity?.order_id || orderEntity?.id;

    if (!rpOrderId) {
      res.json({ received: true });
      return;
    }

    let rows = await sql`
      SELECT * FROM orders WHERE "razorpayOrderId" = ${rpOrderId} LIMIT 1
    `;
    if (rows.length === 0) {
      const noteInternalId =
        paymentEntity?.notes?.internalOrderId || orderEntity?.notes?.internalOrderId;
      if (typeof noteInternalId === 'string' && noteInternalId.trim()) {
        rows = await sql`
          SELECT * FROM orders WHERE id = ${noteInternalId.trim()} LIMIT 1
        `;
      }
    }
    if (rows.length === 0) {
      res.json({ received: true });
      return;
    }

    const order = rows[0];

    if (eventName === 'payment.captured' || eventName === 'order.paid') {
      if (eventName === 'payment.captured' && paymentEntity?.status && paymentEntity.status !== 'captured') {
        res.json({ received: true });
        return;
      }
      if (eventName === 'order.paid' && orderEntity?.status && orderEntity.status !== 'paid') {
        res.json({ received: true });
        return;
      }
      if (order.paymentStatus === 'Paid') {
        res.json({ received: true });
        return;
      }

      const rpPaymentId = paymentEntity?.id || `rp_wh_${Date.now()}`;
      const paidPaise = Number(paymentEntity?.amount ?? orderEntity?.amount_paid ?? 0);
      const currency = paymentEntity?.currency || orderEntity?.currency || 'INR';
      const { due } = getOrderDueRupees(order);
      const expectedPaise = Math.round(due * 100);

      if (currency === 'INR' && paidPaise >= expectedPaise && paidPaise > 0) {
        await markOrderPaidAtomically({
          order,
          razorpayOrderId: rpOrderId,
          razorpayPaymentId: rpPaymentId,
          method: paymentEntity?.method ? `Razorpay (${paymentEntity.method})` : 'Razorpay',
          paidNowRupees: Math.round(paidPaise / 100),
          source: 'webhook',
        });
      }
    } else if (eventName === 'payment.failed' && order.paymentStatus !== 'Paid') {
      const details = parseJsonField<Record<string, any> | null>(order.paymentDetails, null) || {};
      const nextDetails = {
        ...details,
        lastFailure: {
          paymentId: paymentEntity?.id || null,
          reason: paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed',
          code: paymentEntity?.error_code || null,
          date: new Date().toISOString(),
        },
      };

      await sql`
        UPDATE orders
        SET "paymentDetails" = ${JSON.stringify(nextDetails)}::jsonb
        WHERE id = ${order.id} AND "paymentStatus" <> 'Paid'
      `;
    }

    res.json({ received: true });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Razorpay webhook processing error:', err);
    res.status(500).json({ success: false, message: 'Webhook error' });
  }
};
