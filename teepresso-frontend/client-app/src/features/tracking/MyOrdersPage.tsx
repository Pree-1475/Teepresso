import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/context/AuthContext';
import { PackageCheck, Clock, CheckCircle2, ShoppingBag, Mic, CreditCard } from 'lucide-react';
import { Button } from '@/common/components/ui/Button/Button';
import styles from './track-order.module.css';
import { API_BASE_URL, customerFetch, getCustomerToken } from '@/common/config/api';
import { openRazorpayCheckout } from '@/features/checkout/utils/razorpay';

interface LiveOrder {
  id: string;
  orderId: string;
  customerName: string;
  email: string;
  phone: string;
  productName: string;
  category: string;
  totalPieces: number;
  totalAmount: number;
  orderDate: string;
  estimatedDelivery: string;
  currentStage: string;
  paymentStatus?: string;
  paymentDetails?: {
    razorpayPaymentId?: string;
    paidAmount?: number;
    balanceAmount?: number;
  } | null;
  mockupUrl: string;
  mockupStatus: string;
  voiceNoteUrl?: string;
  voiceNoteDuration?: number;
}

export function MyOrdersPage() {
  const { user, isAuthenticated } = useAuth();
  const [orders, setOrders] = useState<LiveOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);

  const fetchLiveOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await customerFetch(`${API_BASE_URL}/orders/my`);
      if (res.status === 401) {
        setOrders([]);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.orders)) {
        setOrders(data.orders);
      } else {
        setError(data.message || 'Failed to load orders');
      }
    } catch (err) {
      console.error('Failed to fetch orders:', err);
      setError('Network error: unable to load order history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && user?.token) {
      fetchLiveOrders();
    } else {
      setOrders([]);
      setError(null);
      setLoading(false);
    }
  }, [isAuthenticated, user?.token, fetchLiveOrders]);

  const handlePayPendingOrder = async (order: LiveOrder) => {
    const authToken = getCustomerToken();
    if (!authToken) return;

    setPayingOrderId(order.id);
    setPaymentError(null);

    try {
      const createRes = await customerFetch(`${API_BASE_URL}/payments/create-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ existingOrderId: order.id }),
      });

      const createData = await createRes.json().catch(() => ({}));
      if (!createRes.ok || !createData.success || !createData.razorpayOrder || !createData.keyId) {
        setPaymentError(createData.message || 'Unable to start payment for this order.');
        return;
      }

      const rpResponse = await openRazorpayCheckout({
        key: createData.keyId,
        amount: createData.razorpayOrder.amount,
        currency: createData.razorpayOrder.currency || 'INR',
        name: 'Teepresso',
        description: `Order ${order.orderId || order.id}`,
        order_id: createData.razorpayOrder.id,
        prefill: {
          name: order.customerName || user?.name || '',
          email: order.email || user?.email || '',
          contact: order.phone || user?.phone || '',
        },
        theme: { color: '#482719' },
      });

      const verifyRes = await customerFetch(`${API_BASE_URL}/payments/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          orderId: order.id,
          razorpay_order_id: rpResponse.razorpay_order_id,
          razorpay_payment_id: rpResponse.razorpay_payment_id,
          razorpay_signature: rpResponse.razorpay_signature,
        }),
      });

      const verifyData = await verifyRes.json().catch(() => ({}));
      if (verifyRes.ok && verifyData.success) {
        await fetchLiveOrders();
      } else {
        setPaymentError(verifyData.message || 'Payment verification failed.');
      }
    } catch (err: any) {
      if (err?.message !== 'PAYMENT_DISMISSED') {
        setPaymentError(err?.message || 'Payment failed. Please try again.');
      }
    } finally {
      setPayingOrderId(null);
    }
  };

  const hasValidSession = Boolean(isAuthenticated && user?.token);

  return (
    <div className={styles.pageContainer}>
      <div className="container" style={{ maxWidth: '850px', margin: '0 auto' }}>

        {/* Header */}
        <div className={styles.heroHeader} style={{ textAlign: 'left', alignItems: 'flex-start', marginBottom: '24px' }}>
          <h1 className={styles.heroTitle} style={{ fontSize: '2rem' }}>
            My Orders
          </h1>
          <p className={styles.heroDesc} style={{ textAlign: 'left' }}>
            {hasValidSession && user ? `Welcome back, ${user.name}! Track and manage your custom apparel orders below.` : 'View and manage all your past and current Teepresso orders.'}
          </p>
        </div>

        {!hasValidSession ? (
          <div className={styles.searchCard} style={{ textAlign: 'center', padding: '48px 24px' }}>
            <PackageCheck size={48} color="#d1d5db" style={{ margin: '0 auto 16px auto' }} />
            <h2 style={{ marginBottom: '8px', fontFamily: 'var(--font-heading)', color: '#1a1a1a' }}>Sign in to view orders</h2>
            <p style={{ color: '#6b7280', marginBottom: '24px', fontSize: '0.95rem' }}>You need to be logged into your Teepresso customer account to view your order history.</p>
            <Link to="/login?redirect=/my-orders">
              <Button variant="primary" size="md">Sign In To Account</Button>
            </Link>
          </div>
        ) : loading ? (
          <div style={{ textAlign: 'center', padding: '64px' }}>
            <div className="animate-spin" style={{ width: '32px', height: '32px', border: '3px solid #f3f4f6', borderTopColor: '#1a1a1a', borderRadius: '50%', margin: '0 auto' }}></div>
            <p style={{ marginTop: '16px', color: '#6b7280' }}>Fetching your live orders from database...</p>
          </div>
        ) : error ? (
          <div style={{ padding: '16px', backgroundColor: '#fee2e2', color: '#b91c1c', borderRadius: '8px', marginBottom: '24px' }}>
            {error}
          </div>
        ) : orders.length === 0 ? (
          <div className={styles.searchCard} style={{ textAlign: 'center', padding: '48px 24px' }}>
            <ShoppingBag size={48} color="#d1d5db" style={{ margin: '0 auto 16px auto' }} />
            <h2 style={{ marginBottom: '8px', fontFamily: 'var(--font-heading)', color: '#1a1a1a' }}>No orders found</h2>
            <p style={{ color: '#6b7280', marginBottom: '24px', fontSize: '0.95rem' }}>You haven't placed any bulk apparel orders yet.</p>
            <Link to="/products">
              <Button variant="primary" size="md">Browse Apparel Catalog</Button>
            </Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {paymentError && (
              <div style={{ padding: '14px 16px', backgroundColor: '#fee2e2', color: '#b91c1c', borderRadius: '8px', fontWeight: 600 }}>
                {paymentError}
              </div>
            )}
            {orders.map((order) => {
              const isDelivered = order.currentStage === 'Delivered';
              const isPaid = order.paymentStatus === 'Paid';
              const balanceDue = Math.max(
                0,
                Number(order.paymentDetails?.balanceAmount ?? (isPaid ? 0 : order.totalAmount || 0))
              );
              return (
                <div key={order.id} className={styles.orderMetaCard} style={{ border: '1px solid #eaeaea', borderRadius: '12px', padding: '20px', backgroundColor: '#ffffff' }}>

                  {/* Top Meta Row */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
                    <div>
                      <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#1a1a1a', fontFamily: 'var(--font-heading)' }}>
                        {order.orderId || order.id}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: '#6b7280', marginTop: '2px' }}>
                        Placed on {order.orderDate || 'Recent'} • {order.totalPieces || 1} Pcs
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{
                        padding: '6px 12px',
                        borderRadius: '20px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        background: isPaid ? '#ecfdf5' : '#fef2f2',
                        color: isPaid ? '#047857' : '#b91c1c',
                        border: isPaid ? '1px solid #a7f3d0' : '1px solid #fecaca',
                      }}>
                        {isPaid ? 'Paid' : order.paymentStatus || 'Payment Pending'}
                      </div>

                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        background: isDelivered ? '#f0fdf4' : '#fffbeb',
                        color: isDelivered ? '#166534' : '#b45309',
                        padding: '6px 14px',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        border: isDelivered ? '1px solid #bbf7d0' : '1px solid #fde68a'
                      }}>
                        {isDelivered ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                        <span>{order.currentStage || 'Order Placed'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Order Details Body */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', paddingTop: '16px', borderTop: '1px dashed #eaeaea' }}>
                    <div>
                      <div style={{ fontSize: '0.95rem', color: '#1a1a1a', fontWeight: 700 }}>
                        {order.productName || 'Custom Bulk Apparel'}
                      </div>
                      <div style={{ fontSize: '0.85rem', color: '#6b7280', marginTop: '2px' }}>
                        Est. Delivery: <strong>{order.estimatedDelivery || '5-7 Days'}</strong>
                      </div>
                      {order.voiceNoteUrl && (
                        <div style={{ marginTop: '6px' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            backgroundColor: '#F0FDF4',
                            color: '#15803D',
                            border: '1px solid #DCFCE7',
                            padding: '2px 8px',
                            borderRadius: '9999px',
                            fontSize: '11px',
                            fontWeight: 600
                          }}>
                            <Mic size={10} /> Voice Note Attached
                          </span>
                        </div>
                      )}
                    </div>

                    <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '8px' }}>
                      <div style={{ fontSize: '1.1rem', color: '#1a1a1a', fontWeight: 800 }}>
                        ₹{Number(order.totalAmount || 0).toLocaleString('en-IN')}
                      </div>
                      {isPaid && order.paymentDetails?.razorpayPaymentId && (
                        <div style={{ fontSize: '0.75rem', color: '#6b7280' }}>
                          Ref: {order.paymentDetails.razorpayPaymentId}
                        </div>
                      )}
                      {!isPaid && balanceDue > 0 && (
                        <button
                          type="button"
                          onClick={() => handlePayPendingOrder(order)}
                          disabled={payingOrderId === order.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '8px',
                            border: 'none',
                            backgroundColor: '#482719',
                            color: '#ffffff',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            cursor: payingOrderId === order.id ? 'wait' : 'pointer',
                          }}
                        >
                          <CreditCard size={14} />
                          <span>
                            {payingOrderId === order.id
                              ? 'Opening Razorpay...'
                              : `Pay ₹${balanceDue.toLocaleString('en-IN')}`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}

export default MyOrdersPage;
