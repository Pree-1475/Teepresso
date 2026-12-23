import crypto from 'crypto';
import { Request, Response } from 'express';
import { sql } from '../../../config/db.js';
import { isStaffRole, timingSafeEqualStrings } from '../../../config/auth.js';
import { processImageUpload, processVoiceNoteUpload, ValidationError } from '../../../config/storageService.js';
import {
  formatOrderRow,
  normalizePhoneCompact,
  parseJsonField,
  prepareAuthoritativeOnlineOrder,
  processOrderItemsAssets,
} from '../services/orderPricing.js';

const formatRedactedProofOrder = (order: any) => ({
  id: order.id,
  orderId: order.orderId,
  productName: order.productName,
  category: order.category,
  totalPieces: order.totalPieces,
  orderDate: order.orderDate,
  estimatedDelivery: order.estimatedDelivery,
  currentStage: order.currentStage,
  mockupUrl: order.mockupUrl,
  mockupStatus: order.mockupStatus,
  revisionNote: order.revisionNote ?? null,
  hasWatermark: Boolean(order.hasWatermark),
  items: parseJsonField<any[]>(order.items, []),
});

const isAuthorizedForOrderProof = (
  req: Request,
  order: any,
  tokenInput: unknown,
  emailOrPhoneInput: unknown
): { authorized: boolean; isStaff: boolean } => {
  if (req.user && isStaffRole(req.user.role)) {
    return { authorized: true, isStaff: true };
  }

  const candidateToken = typeof tokenInput === 'string' ? tokenInput.trim() : '';
  const orderToken = typeof order.approvalToken === 'string' ? order.approvalToken.trim() : '';
  if (candidateToken && orderToken && timingSafeEqualStrings(candidateToken, orderToken)) {
    return { authorized: true, isStaff: false };
  }

  const candidateContact = typeof emailOrPhoneInput === 'string' ? emailOrPhoneInput.trim() : '';
  if (candidateContact) {
    const orderEmail = typeof order.email === 'string' ? order.email.trim().toLowerCase() : '';
    if (orderEmail && candidateContact.toLowerCase() === orderEmail) {
      return { authorized: true, isStaff: false };
    }

    const compactCandidatePhone = normalizePhoneCompact(candidateContact);
    const compactOrderPhone = normalizePhoneCompact(order.phone);
    if (compactCandidatePhone && compactOrderPhone && compactCandidatePhone === compactOrderPhone) {
      return { authorized: true, isStaff: false };
    }
  }

  return { authorized: false, isStaff: false };
};

export const getOrdersController = async (_req: Request, res: Response): Promise<void> => {
  try {
    const orders = await sql`SELECT * FROM orders ORDER BY "createdAt" DESC`;
    res.json({ success: true, orders: orders.map(formatOrderRow) });
  } catch (err) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ success: false, message: 'Server error fetching orders' });
  }
};

export const getMyOrdersController = async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = typeof req.user?.id === 'string' ? req.user.id.trim() : '';
    const userEmail = typeof req.user?.email === 'string' ? req.user.email.trim().toLowerCase() : '';
    const userPhone = normalizePhoneCompact(req.user?.phone);

    if (!userId && !userEmail && !userPhone) {
      res.json({ success: true, orders: [] });
      return;
    }

    const orders = await sql`
      SELECT * FROM orders
      WHERE (
        (${userId} <> '' AND "userId" = ${userId})
        OR
        (${userEmail} <> '' AND LOWER(TRIM(COALESCE(email, ''))) = ${userEmail})
        OR
        (
          ${userPhone} <> ''
          AND REPLACE(REPLACE(REPLACE(REPLACE(TRIM(COALESCE(phone, '')), ' ', ''), '-', ''), '(', ''), ')', '') = ${userPhone}
        )
      )
      ORDER BY "createdAt" DESC
    `;

    res.json({ success: true, orders: orders.map(formatOrderRow) });
  } catch (err) {
    console.error('Error fetching user orders:', err);
    res.status(500).json({ success: false, message: 'Server error fetching your orders' });
  }
};

export const createOfflineOrderController = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      customerName,
      email,
      phone,
      orgName,
      productName,
      category,
      totalPieces,
      totalAmount,
      paymentStatus,
      paidAmount,
      paymentMethod,
      isUrgent,
      deliveryAddress,
      notes,
    } = req.body;

    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    const items = await processOrderItemsAssets(rawItems, 'offline_item');

    const roundedTotal = Math.max(0, Math.round(Number(totalAmount || 0)));
    const rawPaid = paidAmount != null
      ? Number(paidAmount)
      : (paymentStatus === 'Paid' ? roundedTotal : 0);
    const received = Number.isFinite(rawPaid)
      ? Math.max(0, Math.min(roundedTotal, Math.round(rawPaid)))
      : 0;
    const balance = Math.max(0, roundedTotal - received);
    const resolvedPaymentStatus =
      received >= roundedTotal && roundedTotal > 0
        ? 'Paid'
        : received > 0
          ? 'Partially Paid'
          : (paymentStatus === 'Paid' ? 'Paid' : 'Pending');

    const paymentDetailsObj = {
      method: typeof paymentMethod === 'string' && paymentMethod.trim()
        ? paymentMethod.trim()
        : (received > 0 ? 'POS' : 'Pending'),
      paidAmount: received,
      balanceAmount: balance,
      totalAmount: roundedTotal,
      transactions: received > 0
        ? [{
            id: `TXN-${crypto.randomInt(100000000, 1000000000)}`,
            amount: received,
            method: typeof paymentMethod === 'string' && paymentMethod.trim() ? paymentMethod.trim() : 'POS',
            type: received >= roundedTotal ? 'full' : 'advance',
            date: new Date().toISOString(),
          }]
        : [],
    };

    const orderId = `TP-${new Date().getFullYear()}-OFFLINE-${crypto.randomInt(1000, 10000)}`;
    const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const deliveryDate = new Date();
    deliveryDate.setDate(deliveryDate.getDate() + 5);
    const deliveryStr = deliveryDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const id = `ord_${crypto.randomUUID()}`;
    const approvalToken = crypto.randomBytes(24).toString('hex');

    const dispatchDetailsObj = {
      pieceCountVerified: false,
      qualityPassed: false,
      shippingLabelGenerated: false,
      invoiceGenerated: false,
      shippingPartner: '',
      trackingNumber: '',
    };

    const inserted = await sql`
      INSERT INTO orders (
        id, "orderId", "customerName", email, phone, "orgName", "orgType",
        "productName", category, "totalPieces", "totalAmount", "orderDate",
        "estimatedDelivery", "currentStage", "isUrgent", "paymentStatus",
        "paymentDetails", "mockupUrl", "mockupStatus", "softCopyUrl",
        "hasWatermark", "whatsappNotificationSent", "dispatchDetails",
        "deliveryAddress", "approvalToken", notes, items
      ) VALUES (
        ${id}, ${orderId}, ${customerName || 'Walk-in Customer'},
        ${typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : 'offline-customer@teepresso.com'},
        ${phone || ''}, ${orgName || 'Offline Customer Walkin'}, 'Offline',
        ${productName || 'Custom Apparel'}, ${category || 'General'},
        ${Number(totalPieces || 1)}, ${roundedTotal}, ${dateStr},
        ${deliveryStr}, 'Order Placed', ${Boolean(isUrgent)}, ${resolvedPaymentStatus},
        ${JSON.stringify(paymentDetailsObj)}::jsonb, 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&q=80&w=250',
        'Pending Editing', ${null}, true, false,
        ${JSON.stringify(dispatchDetailsObj)}::jsonb,
        ${deliveryAddress || null}, ${approvalToken}, ${notes || 'Offline Order'},
        ${JSON.stringify(items)}::jsonb
      )
      RETURNING *
    `;

    res.status(201).json({
      success: true,
      order: formatOrderRow(inserted[0]),
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error creating offline order:', err);
    res.status(500).json({ success: false, message: err.message || 'Server error creating order' });
  }
};

export const collectQRPaymentController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const orders = await sql`SELECT * FROM orders WHERE id = ${id}`;
    if (orders.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const order = orders[0];

    let upiVpa = 'teepresso@upi';
    let payeeName = 'Teepresso Enterprise';
    const settingsRows = await sql`
      SELECT key, value FROM settings WHERE key IN ('upiVpa', 'payeeName')
    `;
    for (const row of settingsRows) {
      const parsedVal = parseJsonField<string>(row.value, '');
      if (row.key === 'upiVpa' && typeof parsedVal === 'string' && parsedVal.trim()) {
        upiVpa = parsedVal.trim();
      } else if (row.key === 'payeeName' && typeof parsedVal === 'string' && parsedVal.trim()) {
        payeeName = parsedVal.trim();
      }
    }

    const existingDetails = parseJsonField<Record<string, any> | null>(order.paymentDetails, null);
    const total = Math.max(0, Math.round(Number(order.totalAmount || 0)));
    const paidSoFar = Math.max(0, Math.round(Number(existingDetails?.paidAmount ?? (order.paymentStatus === 'Paid' ? total : 0))));
    const amountDue = Math.max(0, total - paidSoFar) || total;

    const upiPayload = `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(payeeName)}&am=${amountDue}&cu=INR&tn=Order_${order.orderId}`;
    const qrImage = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(upiPayload)}`;

    res.json({
      success: true,
      upiLink: upiPayload,
      qrUrl: qrImage,
      amount: amountDue,
      orderId: order.orderId,
      vpa: upiVpa,
    });
  } catch (err) {
    console.error('Error collecting QR payment:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const confirmOfflinePaymentController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const existingRows = await sql`SELECT * FROM orders WHERE id = ${id}`;
    if (existingRows.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const order = existingRows[0];
    const total = Math.max(0, Math.round(Number(order.totalAmount || 0)));
    const existingDetails = parseJsonField<Record<string, any> | null>(order.paymentDetails, null) || {};
    const existingPaid = Math.max(
      0,
      Math.min(total, Math.round(Number(existingDetails.paidAmount ?? (order.paymentStatus === 'Paid' ? total : 0))))
    );
    const remaining = Math.max(0, total - existingPaid);

    const requestedAmount = req.body?.amount != null ? Number(req.body.amount) : remaining;
    const collectAmount = Number.isFinite(requestedAmount) && requestedAmount > 0
      ? Math.min(remaining, Math.round(requestedAmount))
      : remaining;

    const newPaid = Math.min(total, existingPaid + collectAmount);
    const newBalance = Math.max(0, total - newPaid);
    const newStatus = newPaid >= total && total > 0 ? 'Paid' : newPaid > 0 ? 'Partially Paid' : 'Pending';
    const method = typeof req.body?.method === 'string' && req.body.method.trim()
      ? req.body.method.trim()
      : 'QR Code';

    const prevTransactions = Array.isArray(existingDetails.transactions) ? existingDetails.transactions : [];
    const txnId = `TXN-${crypto.randomInt(100000000, 1000000000)}`;
    const nextTransactions = collectAmount > 0
      ? [
          ...prevTransactions,
          {
            id: txnId,
            amount: collectAmount,
            method,
            type: newBalance === 0 ? (existingPaid > 0 ? 'balance' : 'full') : 'advance',
            date: new Date().toISOString(),
          },
        ]
      : prevTransactions;

    const paymentDetails = JSON.stringify({
      ...existingDetails,
      method,
      transactionId: txnId,
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      paidAmount: newPaid,
      balanceAmount: newBalance,
      totalAmount: total,
      transactions: nextTransactions,
    });

    const updated = await sql`
      UPDATE orders
      SET "paymentStatus" = ${newStatus}, "paymentDetails" = ${paymentDetails}::jsonb
      WHERE id = ${id}
      RETURNING *
    `;

    res.json({
      success: true,
      message: newBalance === 0 ? 'Payment confirmed successfully' : 'Advance payment recorded',
      order: formatOrderRow(updated[0]),
    });
  } catch (err) {
    console.error('Error confirming payment:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const updateOrderStageController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { stage } = req.body;

    if (!stage || typeof stage !== 'string' || !stage.trim()) {
      res.status(400).json({ success: false, message: 'Stage is required' });
      return;
    }

    const cleanStage = stage.trim();
    const updated =
      cleanStage === 'Mockup Approved'
        ? await sql`
            UPDATE orders
            SET "currentStage" = ${cleanStage},
                "mockupStatus" = 'Approved',
                "hasWatermark" = false
            WHERE id = ${id}
            RETURNING *
          `
        : await sql`
            UPDATE orders
            SET "currentStage" = ${cleanStage}
            WHERE id = ${id}
            RETURNING *
          `;

    if (updated.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    res.json({
      success: true,
      message: `Order stage updated to ${cleanStage}`,
      order: formatOrderRow(updated[0]),
    });
  } catch (err) {
    console.error('Error updating order stage:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const updateOrderMockupController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      mockupUrl,
      softCopyUrl,
      status,
      action,
      revisionNote,
      token,
      approvalToken,
      emailOrPhone,
    } = req.body;

    const existingRows = await sql`
      SELECT * FROM orders WHERE id = ${id} OR "orderId" = ${id} LIMIT 1
    `;
    if (existingRows.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const existingOrder = existingRows[0];
    const auth = isAuthorizedForOrderProof(
      req,
      existingOrder,
      approvalToken || token || req.query.token,
      emailOrPhone || req.query.emailOrPhone
    );

    if (!auth.authorized) {
      res.status(403).json({
        success: false,
        requiresVerification: true,
        orderId: existingOrder.orderId,
        message: 'Verify your order token, email, or phone number (or sign in as staff) to update this mockup.',
      });
      return;
    }

    if (!auth.isStaff) {
      if (mockupUrl !== undefined || softCopyUrl !== undefined || action !== undefined) {
        res.status(403).json({
          success: false,
          message: 'Customers can only approve or request revisions for a mockup.',
        });
        return;
      }

      if (status !== 'Approved' && status !== 'Revision Requested') {
        res.status(400).json({
          success: false,
          message: "Status must be 'Approved' or 'Revision Requested'",
        });
        return;
      }
    }

    let nextMockupUrl: string | null = existingOrder.mockupUrl ?? null;
    let nextSoftCopyUrl: string | null = existingOrder.softCopyUrl ?? null;

    if (auth.isStaff) {
      if (mockupUrl !== undefined) {
        nextMockupUrl = mockupUrl
          ? await processImageUpload(mockupUrl, 'mockups', `order_${existingOrder.id}`)
          : null;
      }
      if (softCopyUrl !== undefined) {
        nextSoftCopyUrl = softCopyUrl
          ? await processImageUpload(softCopyUrl, 'softcopies', `order_${existingOrder.id}`)
          : null;
      }
    }

    let nextMockupStatus: string | null = existingOrder.mockupStatus ?? null;
    let nextHasWatermark: boolean = Boolean(existingOrder.hasWatermark);
    let nextCurrentStage: string = existingOrder.currentStage;
    let nextWhatsappSent: boolean = Boolean(existingOrder.whatsappNotificationSent);
    const nextRevisionNote: string | null =
      revisionNote !== undefined
        ? (typeof revisionNote === 'string' ? revisionNote : String(revisionNote))
        : (existingOrder.revisionNote ?? null);

    if (auth.isStaff && action === 'send_whatsapp') {
      nextWhatsappSent = true;
      nextMockupStatus = status || 'Customer Approval Pending';
    } else if (status) {
      nextMockupStatus = status;
    }

    if (nextMockupStatus === 'Approved') {
      nextHasWatermark = false;
      nextCurrentStage = 'Mockup Approved';
    } else if (nextMockupStatus === 'Revision Requested') {
      nextCurrentStage = 'Design in Progress';
    }

    const updated = await sql`
      UPDATE orders
      SET "mockupUrl" = ${nextMockupUrl},
          "softCopyUrl" = ${nextSoftCopyUrl},
          "mockupStatus" = ${nextMockupStatus},
          "revisionNote" = ${nextRevisionNote},
          "hasWatermark" = ${nextHasWatermark},
          "currentStage" = ${nextCurrentStage},
          "whatsappNotificationSent" = ${nextWhatsappSent}
      WHERE id = ${existingOrder.id}
      RETURNING *
    `;

    res.json({
      success: true,
      message:
        action === 'send_whatsapp'
          ? 'Mockup sent via WhatsApp notification simulation'
          : 'Mockup updated successfully',
      order: auth.isStaff ? formatOrderRow(updated[0]) : formatRedactedProofOrder(updated[0]),
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error updating mockup:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const updateDispatchController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      pieceCountVerified,
      qualityPassed,
      shippingLabelGenerated,
      invoiceGenerated,
      shippingPartner,
      trackingNumber,
    } = req.body;

    const orders = await sql`SELECT * FROM orders WHERE id = ${id}`;
    if (orders.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const order = orders[0];
    const details = { ...parseJsonField<Record<string, any>>(order.dispatchDetails, {}) };

    if (pieceCountVerified !== undefined) details.pieceCountVerified = Boolean(pieceCountVerified);
    if (qualityPassed !== undefined) details.qualityPassed = Boolean(qualityPassed);

    if (shippingLabelGenerated) {
      details.shippingLabelGenerated = true;
      details.shippingPartner = shippingPartner || 'Delhivery';
      details.trackingNumber = trackingNumber || `TRK-${crypto.randomInt(1000000, 10000000)}`;

      if (Number(order.totalAmount) > 50000 && !details.ewayBillNumber) {
        details.ewayBillNumber = `EWB-${new Date().getFullYear()}${crypto.randomInt(1000000000, 9999999999)}`;
      }
    }

    if (invoiceGenerated) {
      details.invoiceGenerated = true;
    }

    const updated = await sql`
      UPDATE orders
      SET "dispatchDetails" = ${JSON.stringify(details)}::jsonb
      WHERE id = ${id}
      RETURNING *
    `;

    res.json({
      success: true,
      message: 'Dispatch details updated successfully',
      order: formatOrderRow(updated[0]),
    });
  } catch (err) {
    console.error('Error updating dispatch:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const trackOrderController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { orderId, token, emailOrPhone } = req.query;
    if (!orderId || typeof orderId !== 'string' || !orderId.trim()) {
      res.status(400).json({ success: false, message: 'Order ID is required' });
      return;
    }

    const lookup = orderId.trim();
    const orders = await sql`
      SELECT * FROM orders
      WHERE "orderId" = ${lookup} OR id = ${lookup}
      LIMIT 1
    `;

    if (orders.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const order = orders[0];
    const auth = isAuthorizedForOrderProof(req, order, token, emailOrPhone);

    if (!auth.authorized) {
      res.status(403).json({
        success: false,
        requiresVerification: true,
        orderId: order.orderId,
        message: 'Verify your order email or phone number to view this proof.',
      });
      return;
    }

    res.json({
      success: true,
      order: formatRedactedProofOrder(order),
    });
  } catch (err) {
    console.error('Error tracking order:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const createOrderController = async (req: Request, res: Response): Promise<void> => {
  try {
    const prepared = await prepareAuthoritativeOnlineOrder(req.body, req.user);

    const inserted = await sql`
      INSERT INTO orders (
        id, "orderId", "userId", "customerName", email, phone, "orgName", "orgType",
        "productName", category, "totalPieces", "totalAmount", "orderDate",
        "estimatedDelivery", "currentStage", "isUrgent", "paymentStatus",
        "paymentDetails", "mockupUrl", "mockupStatus", "softCopyUrl",
        "hasWatermark", "whatsappNotificationSent", "dispatchDetails",
        "deliveryAddress", "approvalToken", notes, items,
        "voiceNoteUrl", "voiceNoteDuration"
      ) VALUES (
        ${prepared.id}, ${prepared.orderId}, ${prepared.userId}, ${prepared.customerName}, ${prepared.email}, ${prepared.phone},
        ${prepared.orgName}, ${prepared.orgType},
        ${prepared.productName}, ${prepared.category},
        ${prepared.totalPieces}, ${prepared.totalAmount}, ${prepared.orderDate},
        ${prepared.estimatedDelivery}, 'Order Placed', ${prepared.isUrgent}, 'Pending',
        ${null}, 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&q=80&w=250',
        'Pending Editing', ${null}, true, false,
        ${JSON.stringify(prepared.dispatchDetailsObj)}::jsonb,
        ${prepared.deliveryAddress}, ${prepared.approvalToken}, ${prepared.notes},
        ${JSON.stringify(prepared.items)}::jsonb,
        ${prepared.voiceNoteUrl}, ${prepared.voiceNoteDuration}
      )
      RETURNING *
    `;

    res.status(201).json({ success: true, order: formatOrderRow(inserted[0]) });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error creating order:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const uploadVoiceNoteController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { audioData, duration, orderId } = req.body;
    if (!audioData) {
      res.status(400).json({ success: false, message: 'Audio data is required' });
      return;
    }
    const voiceNoteUrl = await processVoiceNoteUpload(audioData, orderId || 'voice');
    res.json({
      success: true,
      voiceNoteUrl,
      duration: duration ? Number(duration) : null,
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error in uploadVoiceNoteController:', err);
    res.status(500).json({ success: false, message: err.message || 'Error processing audio upload' });
  }
};

export const updateOrderFullController = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const {
      currentStage,
      paymentStatus,
      notes,
      customerName,
      email,
      phone,
      isUrgent,
      mockupStatus,
      revisionNote,
      deliveryAddress,
    } = req.body;
    let items = req.body.items;

    const existing = await sql`SELECT * FROM orders WHERE id = ${id}`;
    if (existing.length === 0) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const existingOrder = existing[0];

    if (items !== undefined) {
      const rawItems = Array.isArray(items) ? items : [];
      items = await processOrderItemsAssets(rawItems, 'order_edit');
    }

    let nextStage: string = currentStage ?? existingOrder.currentStage;
    let nextMockupStatus: string | null = mockupStatus ?? existingOrder.mockupStatus ?? null;
    let nextHasWatermark: boolean =
      req.body.hasWatermark !== undefined ? Boolean(req.body.hasWatermark) : Boolean(existingOrder.hasWatermark);

    if (mockupStatus === 'Approved' || currentStage === 'Mockup Approved') {
      nextHasWatermark = false;
      if (mockupStatus === 'Approved' && !currentStage) {
        if (!['In Transit', 'Delivered'].includes(existingOrder.currentStage)) {
          nextStage = 'Mockup Approved';
        }
      }
      if (currentStage === 'Mockup Approved' && !mockupStatus) {
        nextMockupStatus = 'Approved';
      }
    }

    const cleanEmail = email !== undefined ? (email ? String(email).trim().toLowerCase() : null) : existingOrder.email;

    const updated = await sql`
      UPDATE orders
      SET "currentStage" = ${nextStage},
          "paymentStatus" = COALESCE(${paymentStatus}, "paymentStatus"),
          notes = COALESCE(${notes}, notes),
          "customerName" = COALESCE(${customerName}, "customerName"),
          email = ${cleanEmail},
          phone = COALESCE(${phone}, phone),
          "isUrgent" = COALESCE(${isUrgent}, "isUrgent"),
          "mockupStatus" = ${nextMockupStatus},
          "hasWatermark" = ${nextHasWatermark},
          "revisionNote" = COALESCE(${revisionNote}, "revisionNote"),
          "deliveryAddress" = COALESCE(${deliveryAddress}, "deliveryAddress"),
          items = COALESCE(${items !== undefined ? JSON.stringify(items) : null}::jsonb, items)
      WHERE id = ${id}
      RETURNING *
    `;

    res.json({
      success: true,
      message: 'Order updated successfully',
      order: formatOrderRow(updated[0]),
    });
  } catch (err: any) {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    console.error('Error updating order:', err);
    res.status(500).json({ success: false, message: 'Server error updating order' });
  }
};
