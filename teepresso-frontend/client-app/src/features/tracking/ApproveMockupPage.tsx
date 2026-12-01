import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Edit3, Send, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/common/components/ui/Button/Button';
import { API_BASE_URL } from '@/common/config/api';
import styles from './approval.module.css';

function ApprovalFlowContent() {
  const [searchParams, setSearchParams] = useSearchParams();
  const orderId = (searchParams.get('order') || '').trim();
  const approvalToken = (searchParams.get('token') || '').trim();

  const [orderInput, setOrderInput] = useState('');
  const [emailOrPhoneInput, setEmailOrPhoneInput] = useState('');
  const [verifiedEmailOrPhone, setVerifiedEmailOrPhone] = useState('');
  const [requiresVerification, setRequiresVerification] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<string>('');
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const [order, setOrder] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(orderId));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [status, setStatus] = useState<'pending' | 'approved' | 'revision'>('pending');
  const [showRevisionForm, setShowRevisionForm] = useState<boolean>(false);
  const [revisionNote, setRevisionNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const fetchOrderDetails = useCallback(async (overrideEmailOrPhone?: string) => {
    if (!orderId) {
      setLoading(false);
      setOrder(null);
      setErrorMsg(null);
      setRequiresVerification(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setVerificationError(null);

    const activeCredential = (overrideEmailOrPhone ?? verifiedEmailOrPhone).trim();
    const params = new URLSearchParams({ orderId });
    if (approvalToken) params.set('token', approvalToken);
    if (activeCredential) params.set('emailOrPhone', activeCredential);

    try {
      const response = await fetch(`${API_BASE_URL}/orders/track?${params.toString()}`);
      const data = await response.json().catch(() => ({}));

      if (response.status === 403 && data.requiresVerification) {
        setOrder(null);
        setRequiresVerification(true);
        setVerificationMessage(data.message || 'Verify your order email or phone number to view this proof.');
        if (overrideEmailOrPhone !== undefined) {
          setVerificationError(data.message || 'The email or phone number did not match this order.');
        }
        return;
      }

      if (response.ok && data.success && data.order) {
        setRequiresVerification(false);
        setVerificationError(null);
        if (activeCredential) {
          setVerifiedEmailOrPhone(activeCredential);
        }
        setOrder(data.order);
        if (data.order.mockupStatus === 'Approved') {
          setStatus('approved');
        } else if (data.order.mockupStatus === 'Revision Requested') {
          setStatus('revision');
          setRevisionNote(data.order.revisionNote || '');
        } else {
          setStatus('pending');
        }
      } else {
        setRequiresVerification(false);
        setOrder(null);
        setErrorMsg(data.message || 'Order design proof not found. Verify the URL link.');
      }
    } catch {
      setErrorMsg('Unable to retrieve design proof details. Check connection.');
    } finally {
      setLoading(false);
    }
  }, [orderId, approvalToken, verifiedEmailOrPhone]);

  useEffect(() => {
    setVerifiedEmailOrPhone('');
    setEmailOrPhoneInput('');
    setRequiresVerification(false);
    setVerificationError(null);
    fetchOrderDetails('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, approvalToken]);

  const handleOrderLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const nextOrder = orderInput.trim();
    if (!nextOrder) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('order', nextOrder);
    setSearchParams(nextParams);
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = emailOrPhoneInput.trim();
    if (!trimmed) return;
    fetchOrderDetails(trimmed);
  };

  const buildAuthPayload = () => {
    const auth: Record<string, string> = {};
    if (approvalToken) auth.token = approvalToken;
    if (verifiedEmailOrPhone) auth.emailOrPhone = verifiedEmailOrPhone;
    return auth;
  };

  const handleApprove = async () => {
    if (!order) return;
    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/orders/${order.id}/mockup`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'Approved',
          ...buildAuthPayload(),
        })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        setStatus('approved');
        setOrder((prev: any) =>
          prev
            ? {
                ...prev,
                hasWatermark: false,
                mockupStatus: 'Approved',
                currentStage: data.order?.currentStage || 'Mockup Approved',
                ...(data.order || {}),
              }
            : prev
        );
      } else {
        alert(data.message || 'Failed to submit approval.');
      }
    } catch {
      alert('Network error submitting design approval.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/orders/${order.id}/mockup`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'Revision Requested',
          revisionNote,
          ...buildAuthPayload(),
        })
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success) {
        setStatus('revision');
      } else {
        alert(data.message || 'Failed to submit revision notes.');
      }
    } catch {
      alert('Network error submitting revision.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!orderId) {
    return (
      <div className={styles.pageContainer}>
        <div className="container">
          <div className={styles.heroHeader}>
            <span className={styles.heroBadge}>🎨 FINAL MOCKUP APPROVAL</span>
            <h1 className={styles.heroTitle}>Review Digital Proof</h1>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              Enter your order ID to view and approve your custom apparel mockup.
            </p>
          </div>
          <div className={styles.approvalCard}>
            <form onSubmit={handleOrderLookup} className={styles.revisionBox} style={{ marginTop: 0 }}>
              <label htmlFor="approve-order-id" className={styles.revisionLabel}>
                Order ID *
              </label>
              <input
                id="approve-order-id"
                type="text"
                value={orderInput}
                onChange={(e) => setOrderInput(e.target.value)}
                placeholder="e.g. TP-2026-1234"
                className={styles.revisionTextarea}
                required
              />
              <Button variant="primary" size="md" type="submit">
                View Design Proof
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={styles.pageContainer} style={{ display: 'flex', justifyContent: 'center', padding: '60px 0' }}>
        <Loader2 className="animate-spin" size={32} color="#0F0F11" />
      </div>
    );
  }

  if (requiresVerification) {
    return (
      <div className={styles.pageContainer}>
        <div className="container">
          <div className={styles.heroHeader}>
            <span className={styles.heroBadge}>🎨 FINAL MOCKUP APPROVAL</span>
            <h1 className={styles.heroTitle}>Verify Your Order</h1>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              Order ID: <strong>{orderId}</strong>
            </p>
          </div>

          <div className={styles.approvalCard}>
            <ShieldCheck size={36} color="var(--color-primary-600)" style={{ margin: '0 auto 12px' }} />
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', marginBottom: '16px' }}>
              {verificationMessage || 'Verify your order email or phone number to view this proof.'}
            </p>

            {verificationError && (
              <div style={{ backgroundColor: '#fee2e2', color: '#b91c1c', padding: '10px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, marginBottom: '12px' }}>
                {verificationError}
              </div>
            )}

            <form onSubmit={handleVerifySubmit} className={styles.revisionBox} style={{ marginTop: 0 }}>
              <label htmlFor="verify-email-phone" className={styles.revisionLabel}>
                Order Email or Phone Number *
              </label>
              <input
                id="verify-email-phone"
                type="text"
                value={emailOrPhoneInput}
                onChange={(e) => setEmailOrPhoneInput(e.target.value)}
                placeholder="e.g. rahul@gmail.com or 9876543210"
                className={styles.revisionTextarea}
                required
              />
              <Button variant="primary" size="md" type="submit">
                Verify &amp; View Proof
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (errorMsg || !order) {
    return (
      <div className={styles.pageContainer}>
        <div className="container" style={{ textAlign: 'center', padding: '40px' }}>
          <h2>Proof Not Found</h2>
          <p style={{ color: 'var(--color-text-secondary)', marginTop: '8px' }}>{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.pageContainer}>
      <div className="container">

        {/* Header */}
        <div className={styles.heroHeader}>
          <span className={styles.heroBadge}>🎨 FINAL MOCKUP APPROVAL</span>
          <h1 className={styles.heroTitle}>Review Digital Proof</h1>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
            Order ID: <strong>{order.orderId}</strong> • {order.totalPieces} Pcs ({order.productName})
          </p>
        </div>

        {/* Approval Card */}
        <div className={styles.approvalCard}>

          {/* Watermarked Mockup Canvas */}
          <div className={styles.mockupWatermarkedStage}>
            <img
              src={order.mockupUrl}
              alt="Final Watermarked Mockup Proof"
              className={styles.mockupImage}
            />

            {/* Teepresso Watermark Overlay */}
            {order.hasWatermark && (
              <div className={styles.watermarkPatternOverlay}>
                <span className={styles.watermarkText}>TEEPRESSO PROOF</span>
              </div>
            )}
          </div>

          {status === 'pending' && (
            <>
              <h2 className={styles.questionTitle}>Does this look good?</h2>

              <div className={styles.actionBtnGroup}>
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleApprove}
                  disabled={submitting}
                  leftIcon={submitting ? <Loader2 className="animate-spin" size={18} /> : <Check size={18} />}
                  style={{ backgroundColor: '#217336' }}
                >
                  Approve Design
                </Button>

                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => setShowRevisionForm(!showRevisionForm)}
                  disabled={submitting}
                  leftIcon={<Edit3 size={18} />}
                >
                  Request Changes
                </Button>
              </div>

              {/* Revision Request Form */}
              {showRevisionForm && (
                <form onSubmit={handleSendRevision} className={styles.revisionBox}>
                  <label className={styles.revisionLabel}>
                    Describe your requested change for our Editing Team:
                  </label>
                  <textarea
                    value={revisionNote}
                    onChange={(e) => setRevisionNote(e.target.value)}
                    placeholder="e.g. 'Please move the logo slightly higher' or 'Make the font bolder'."
                    className={styles.revisionTextarea}
                    rows={3}
                    required
                  />
                  <Button variant="primary" size="sm" type="submit" disabled={submitting} leftIcon={submitting ? <Loader2 className="animate-spin" size={14} /> : <Send size={14} />}>
                    Send Revision to Editing Team
                  </Button>
                </form>
              )}
            </>
          )}

          {status === 'approved' && (
            <div className={styles.statusNotice}>
              ✅ Thank you! Design approved. Order #{order.orderId} has been moved to production & printing!
            </div>
          )}

          {status === 'revision' && (
            <div className={styles.statusNotice} style={{ backgroundColor: '#fdf5e6', color: '#965f00' }}>
              📩 Revision requested! Your notes (&quot;{revisionNote}&quot;) have been returned to our Editing Team. You will receive an updated proof shortly.
            </div>
          )}

        </div>

      </div>
    </div>
  );
}

export const ApproveMockupPage = () => {
  return (
    <Suspense fallback={<div>Loading Approval View...</div>}>
      <ApprovalFlowContent />
    </Suspense>
  );
};

export default ApproveMockupPage;
