import React, { useState, useEffect } from 'react';
import { Search, Filter, Download, ShieldAlert, X, CheckCircle, Clock, Save, Truck, CreditCard, Package, Mic, FileText, Image as ImageIcon } from 'lucide-react';
import styles from './OrdersPage.module.css';
import { API_BASE_URL, adminFetch, getStoredAdminUser } from '@/common/config/api';
import {
  GARMENT_VIEWS,
  PLACEMENT_REGIONS,
  resolveFabricHex,
  formatSizesSummary,
  generateOrderMockupPdf,
  downloadRawArtwork,
  downloadAudioFile,
} from './utils/mockupPdfGenerator';

interface OrderItem {
  id?: string;
  name?: string;
  productName?: string;
  color?: string;
  colorHex?: string;
  pattern?: string;
  size?: string;
  sizes?: Record<string, number> | string[] | string;
  quantity?: number;
  qty?: number;
  totalPieces?: number;
  unitPrice?: number;
  totalPrice?: number;
  placements?: Record<string, any>;
}

interface Order {
  id: string;
  orderId: string;
  customerName: string;
  email: string;
  phone: string;
  orgName: string;
  orgType: string;
  deliveryAddress?: string;
  productName: string;
  category: string;
  totalPieces: number;
  totalAmount: number;
  orderDate: string;
  estimatedDelivery: string;
  currentStage: string;
  isUrgent: boolean;
  paymentStatus: string;
  paymentDetails: any;
  razorpayOrderId?: string | null;
  mockupUrl: string;
  mockupStatus: string;
  notes: string;
  items: OrderItem[] | string;
  dispatchDetails?: any;
  voiceNoteUrl?: string;
  voiceNoteDuration?: number;
}

const PRODUCTION_STAGES = [
  'Order Placed',
  'Mockup Approved',
  'In Transit',
  'Delivered'
];

export function OrdersPage() {
  const user = getStoredAdminUser();
  const isManager = user?.role === 'manager';

  const [orders, setOrders] = useState<Order[]>([]);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [paymentFilter, setPaymentFilter] = useState<string>('All');
  const [filterOpen, setFilterOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  
  // Modal Edit States
  const [editStage, setEditStage] = useState('');
  const [editPaymentStatus, setEditPaymentStatus] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [updating, setUpdating] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const handleDownloadMockupPdf = async (order: Order, item: OrderItem) => {
    setIsGeneratingPdf(true);
    try {
      await generateOrderMockupPdf({
        orderId: order.orderId || order.id,
        customerName: order.customerName,
        email: order.email,
        phone: order.phone,
        orgName: order.orgName,
        orgType: order.orgType,
        deliveryAddress: order.deliveryAddress,
        orderDate: order.orderDate,
        estimatedDelivery: order.estimatedDelivery,
        totalAmount: order.totalAmount,
        paymentStatus: order.paymentStatus,
        productName: item.productName || item.name || order.productName,
        color: item.color,
        colorHex: item.colorHex,
        size: formatSizesSummary(item.sizes, item.size),
        sizes: item.sizes,
        totalPieces: item.totalPieces || item.quantity || item.qty || order.totalPieces,
        notes: order.notes,
        placements: item.placements || {},
      });
    } catch (err) {
      console.error('Failed to generate mockup PDF:', err);
      alert('Failed to generate PDF mockup. Check console for details.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const res = await adminFetch(`${API_BASE_URL}/orders`);
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.orders)) {
        setOrders(data.orders);
      }
    } catch (err) {
      console.error('Failed to load orders:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInspector = (order: Order) => {
    setSelectedOrder(order);
    setEditStage(order.currentStage || 'Order Placed');
    setEditPaymentStatus(order.paymentStatus || 'Pending');
    setEditNotes(order.notes || '');
    setSaveSuccess(null);
    setSaveError(null);
  };

  const handleSaveOrderUpdates = async () => {
    if (!selectedOrder) return;
    setUpdating(true);
    setSaveSuccess(null);
    setSaveError(null);

    const payload: Record<string, any> = {
      currentStage: editStage,
      paymentStatus: editPaymentStatus,
      notes: editNotes
    };
    if (editStage === 'Mockup Approved') {
      payload.mockupStatus = 'Approved';
    }

    try {
      const res = await adminFetch(`${API_BASE_URL}/orders/${selectedOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success && data.order) {
        setSaveSuccess('Order updated successfully!');
        setSelectedOrder(data.order);
        // Refresh full table
        fetchOrders();
        setTimeout(() => setSaveSuccess(null), 3000);
      } else {
        setSaveError(data.message || 'Failed to update order');
      }
    } catch (err) {
      console.error(err);
      setSaveError('Network error while saving order details');
    } finally {
      setUpdating(false);
    }
  };

  const filtered = orders.filter(o => {
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      (o.orderId && o.orderId.toLowerCase().includes(q)) ||
      (o.customerName && o.customerName.toLowerCase().includes(q)) ||
      (o.orgName && o.orgName.toLowerCase().includes(q)) ||
      (o.productName && o.productName.toLowerCase().includes(q));
    const matchesStage = stageFilter === 'All' || (o.currentStage || 'Order Placed') === stageFilter;
    const matchesPayment = paymentFilter === 'All' || (o.paymentStatus || 'Pending') === paymentFilter;
    return matchesSearch && matchesStage && matchesPayment;
  });

  const activeFilterCount = (stageFilter !== 'All' ? 1 : 0) + (paymentFilter !== 'All' ? 1 : 0);

  const handleExportCsv = () => {
    if (filtered.length === 0) {
      alert('No orders match the current view to export.');
      return;
    }

    const csvEscape = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Order ID',
      'Customer',
      'Organization',
      'Org Type',
      'Product',
      'Category',
      'Total Pieces',
      'Total Amount',
      'Payment Status',
      'Production Stage',
      'Priority',
      'Order Date',
      'Delivery Address',
    ];

    const rows = filtered.map(o => [
      csvEscape(o.orderId || o.id),
      csvEscape(isManager ? 'Masked' : (o.customerName || 'Customer')),
      csvEscape(o.orgName || 'Individual'),
      csvEscape(o.orgType || ''),
      csvEscape(o.productName || 'Custom Apparel'),
      csvEscape(o.category || 'Bulk Order'),
      Number(o.totalPieces || 0),
      Number(o.totalAmount || 0),
      csvEscape(o.paymentStatus || 'Pending'),
      csvEscape(o.currentStage || 'Order Placed'),
      csvEscape(o.isUrgent ? 'Express' : 'Standard'),
      csvEscape(o.orderDate || ''),
      csvEscape(isManager ? 'Masked' : (o.deliveryAddress || '')),
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `teepresso_orders_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getOrderVoiceNote = (order: Order): { url: string; duration?: number } | null => {
    if (order.voiceNoteUrl) {
      return { url: order.voiceNoteUrl, duration: order.voiceNoteDuration };
    }
    const items = parsedItems(order.items);
    for (const it of items) {
      if ((it as any).voiceNote || (it as any).artwork?.voiceNote) {
        return {
          url: (it as any).voiceNote || (it as any).artwork?.voiceNote,
          duration: (it as any).voiceNoteDuration || (it as any).artwork?.voiceNoteDuration
        };
      }
    }
    return null;
  };

  const parsedItems = (items: OrderItem[] | string | undefined): OrderItem[] => {
    if (!items) return [];
    if (Array.isArray(items)) return items;
    try {
      return JSON.parse(items);
    } catch {
      return [];
    }
  };

  return (
    <div className={styles.workspace}>
      {/* Header */}
      <div className={styles.header} style={{ marginBottom: '24px' }}>
        <div>
          <h1 className={styles.title}>Orders Queue</h1>
          <p className={styles.subtitle}>View newly placed orders and track overall progress.</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className={styles.toolbar} style={{ marginBottom: '20px' }}>
        <div className={styles.searchBox}>
          <Search size={14} className="text-muted" />
          <input
            type="text"
            placeholder="Search Order ID, Customer Name, Organization..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className={styles.searchInput}
          />
        </div>
        
        <div className={styles.filterGroup} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setFilterOpen(prev => !prev)}
            className="erp-btn-secondary"
            style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              borderColor: activeFilterCount > 0 ? 'var(--color-primary)' : undefined,
              color: activeFilterCount > 0 ? 'var(--color-primary-light)' : undefined,
            }}
          >
            <Filter size={14} />
            <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>

          {filterOpen && (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                zIndex: 50,
                backgroundColor: 'var(--color-surface-white)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                minWidth: '250px',
                boxShadow: 'var(--shadow-lg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Production Stage
                </label>
                <select
                  value={stageFilter}
                  onChange={e => setStageFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-beige)',
                    color: 'var(--color-text-title)',
                    fontSize: '12px',
                  }}
                >
                  <option value="All">All Stages</option>
                  {PRODUCTION_STAGES.map(stage => (
                    <option key={stage} value={stage}>{stage}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--color-text-muted)', marginBottom: '4px' }}>
                  Payment Status
                </label>
                <select
                  value={paymentFilter}
                  onChange={e => setPaymentFilter(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-beige)',
                    color: 'var(--color-text-title)',
                    fontSize: '12px',
                  }}
                >
                  <option value="All">All Payments</option>
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending</option>
                  <option value="Partially Paid">Partially Paid</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setStageFilter('All');
                    setPaymentFilter('All');
                  }}
                  style={{ fontSize: '11px', color: 'var(--color-text-muted)', textDecoration: 'underline' }}
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  className="erp-btn-primary"
                  style={{ padding: '4px 10px', fontSize: '11px' }}
                >
                  Apply
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="erp-btn-secondary"
            style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Clean Table */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--color-text-muted)' }}>Loading orders database...</div>
      ) : (
        <div className="erp-table-container">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Customer & Org</th>
                <th>Apparel Specs</th>
                <th>Quantity</th>
                <th>Total Amount</th>
                <th>Payment</th>
                <th>Production Stage</th>
                <th>Priority</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(item => (
                <tr key={item.id} onClick={() => handleOpenInspector(item)} style={{ cursor: 'pointer' }}>
                  <td className="text-mono" style={{ fontWeight: 'bold', color: 'var(--color-primary)' }}>{item.orderId || item.id}</td>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--color-text-title)' }}>
                      {isManager ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#fee2e2', color: '#991b1b', padding: '2px 6px', borderRadius: '4px', fontSize: '11px' }}>
                          <ShieldAlert size={10} /> Masked
                        </span>
                      ) : (item.customerName || 'Customer')}
                    </div>
                    <div className="text-muted" style={{ fontSize: '11px' }}>{item.orgName || 'Individual'}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{item.productName || 'Custom Apparel'}</div>
                    <div className="text-muted" style={{ fontSize: '11px' }}>{item.category || 'Bulk Order'}</div>
                    {getOrderVoiceNote(item) && (
                      <div style={{ marginTop: '4px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          backgroundColor: '#ECFDF5',
                          color: '#065F46',
                          border: '1px solid #A7F3D0',
                          borderRadius: '9999px',
                          padding: '2px 8px',
                          fontSize: '11px',
                          fontWeight: 600
                        }}>
                          <Mic size={10} color="#059669" /> Voice Note
                        </span>
                      </div>
                    )}
                  </td>
                  <td><strong>{item.totalPieces || 0}</strong> pcs</td>
                  <td style={{ fontWeight: 700 }}>₹{Number(item.totalAmount || 0).toLocaleString('en-IN')}</td>
                  <td>
                    <span style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: item.paymentStatus === 'Paid' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                      color: item.paymentStatus === 'Paid' ? '#10b981' : '#d97706',
                      border: item.paymentStatus === 'Paid' ? '1px solid #10b981' : '1px solid #d97706'
                    }}>
                      {item.paymentStatus || 'Pending'}
                    </span>
                  </td>
                  <td>
                    <span style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      backgroundColor: item.currentStage === 'Delivered' ? 'rgba(16, 185, 129, 0.1)' : 'var(--color-surface-hover)',
                      color: item.currentStage === 'Delivered' ? '#10b981' : 'var(--color-text-title)',
                      border: '1px solid var(--color-border)'
                    }}>
                      {item.currentStage || 'Order Placed'}
                    </span>
                  </td>
                  <td>
                    {item.isUrgent ? (
                      <span className="badge badge-danger">Express</span>
                    ) : (
                      <span className="text-muted">Standard</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Redesigned Clean Wagtail-Style Order Inspector Modal */}
      {selectedOrder && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1000,
          backdropFilter: 'blur(2px)'
        }}>
          <div style={{
            backgroundColor: 'var(--color-surface-white)',
            border: '1px solid var(--color-border)',
            borderRadius: '8px',
            width: '92%',
            maxWidth: '800px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3)',
            position: 'relative'
          }}>
            
            {/* Modal Top Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border)', paddingBottom: '16px', marginBottom: '20px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2 style={{ margin: 0, fontSize: '1.25rem', color: 'var(--color-text-title)' }}>
                    Order Inspection: <strong>{selectedOrder.orderId || selectedOrder.id}</strong>
                  </h2>
                  {selectedOrder.isUrgent && (
                    <span style={{ backgroundColor: '#ef4444', color: '#fff', fontSize: '10px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px' }}>
                      EXPRESS PRIORITY
                    </span>
                  )}
                </div>
                <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Placed on {selectedOrder.orderDate || 'Recent'}</span>
              </div>
              <button 
                onClick={() => setSelectedOrder(null)} 
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--color-text-muted)',
                  padding: '4px'
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Notifications */}
            {saveSuccess && (
              <div style={{ padding: '10px 14px', backgroundColor: 'rgba(16, 185, 129, 0.1)', borderLeft: '4px solid #10b981', color: '#065f46', borderRadius: '4px', marginBottom: '16px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CheckCircle size={16} />
                <span>{saveSuccess}</span>
              </div>
            )}

            {saveError && (
              <div style={{ padding: '10px 14px', backgroundColor: '#fee2e2', borderLeft: '4px solid #ef4444', color: '#b91c1c', borderRadius: '4px', marginBottom: '16px', fontWeight: 600 }}>
                {saveError}
              </div>
            )}

            {/* Details Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '24px' }}>
              
              {/* Customer Info Box */}
              <div style={{ backgroundColor: 'var(--color-surface-hover)', padding: '16px', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--color-text-title)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Customer Details
                </h4>
                {isManager ? (
                  <div style={{ color: '#991b1b', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <ShieldAlert size={14} /> Contact Details Masked (Manager Role)
                  </div>
                ) : (
                  <div style={{ fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div><strong>Name:</strong> {selectedOrder.customerName || 'N/A'}</div>
                    <div><strong>Email:</strong> {selectedOrder.email || 'N/A'}</div>
                    <div><strong>Phone:</strong> {selectedOrder.phone || 'N/A'}</div>
                    <div><strong>Organization:</strong> {selectedOrder.orgName} ({selectedOrder.orgType || 'Individual'})</div>
                    <div><strong>Delivery Address:</strong> {selectedOrder.deliveryAddress || 'N/A'}</div>
                  </div>
                )}
              </div>

              {/* Order Financials Box */}
              <div style={{ backgroundColor: 'var(--color-surface-hover)', padding: '16px', borderRadius: '6px', border: '1px solid var(--color-border)' }}>
                <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--color-text-title)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Financials & Payment
                </h4>
                <div style={{ fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div><strong>Total Quantity:</strong> {selectedOrder.totalPieces || 0} Pieces</div>
                  <div><strong>Total Amount:</strong> ₹{Number(selectedOrder.totalAmount || 0).toLocaleString('en-IN')}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                    <strong>Payment Status:</strong>
                    <select
                      value={editPaymentStatus}
                      onChange={e => setEditPaymentStatus(e.target.value)}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--color-border)',
                        backgroundColor: 'var(--color-surface-white)',
                        color: 'var(--color-text-title)',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    >
                      <option value="Pending">Pending</option>
                      <option value="Paid">Paid</option>
                      <option value="Partially Paid">Partially Paid</option>
                    </select>
                  </div>
                  {selectedOrder.paymentDetails && (
                    <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px dashed var(--color-border)', fontSize: '11.5px', color: 'var(--color-text-muted)', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {selectedOrder.paymentDetails.method && (
                        <div><strong>Method:</strong> {selectedOrder.paymentDetails.method}</div>
                      )}
                      {(selectedOrder.paymentDetails.razorpayPaymentId || selectedOrder.paymentDetails.transactionId) && (
                        <div><strong>Payment ID:</strong> {selectedOrder.paymentDetails.razorpayPaymentId || selectedOrder.paymentDetails.transactionId}</div>
                      )}
                      {(selectedOrder.razorpayOrderId || selectedOrder.paymentDetails.razorpayOrderId) && (
                        <div><strong>Razorpay Order:</strong> {selectedOrder.razorpayOrderId || selectedOrder.paymentDetails.razorpayOrderId}</div>
                      )}
                      {selectedOrder.paymentDetails.paidAmount !== undefined && (
                        <div>
                          <strong>Paid:</strong> ₹{Number(selectedOrder.paymentDetails.paidAmount || 0).toLocaleString('en-IN')}
                          {Number(selectedOrder.paymentDetails.balanceAmount || 0) > 0 && (
                            <> • <strong>Balance:</strong> ₹{Number(selectedOrder.paymentDetails.balanceAmount).toLocaleString('en-IN')}</>
                          )}
                        </div>
                      )}
                      {selectedOrder.paymentDetails.lastFailure?.reason && selectedOrder.paymentStatus !== 'Paid' && (
                        <div style={{ color: '#b91c1c' }}>
                          <strong>Last Attempt Failed:</strong> {selectedOrder.paymentDetails.lastFailure.reason}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* Production Stage Control Section */}
            <div style={{ border: '1px solid var(--color-border)', padding: '16px', borderRadius: '6px', marginBottom: '24px', backgroundColor: 'var(--color-surface-white)' }}>
              <label style={{ display: 'block', fontWeight: 700, fontSize: '14px', marginBottom: '8px', color: 'var(--color-text-title)' }}>
                Update Production Stage:
              </label>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <select
                  disabled={updating}
                  value={editStage}
                  onChange={e => setEditStage(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border)',
                    fontWeight: 600,
                    fontSize: '14px',
                    backgroundColor: 'var(--color-surface-hover)',
                    color: 'var(--color-text-title)'
                  }}
                >
                  {PRODUCTION_STAGES.map(stage => (
                    <option key={stage} value={stage}>{stage}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Itemized Order Breakdown Table */}
            <div style={{ marginBottom: '24px' }}>
              <h4 style={{ margin: '0 0 10px 0', fontSize: '14px', color: 'var(--color-text-title)' }}>
                Ordered Items Breakdown
              </h4>
              {parsedItems(selectedOrder.items).length === 0 ? (
                <div style={{ padding: '12px', backgroundColor: 'var(--color-surface-hover)', borderRadius: '6px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                  {selectedOrder.productName} ({selectedOrder.totalPieces} Pcs)
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ backgroundColor: 'var(--color-surface-hover)', borderBottom: '1px solid var(--color-border)', textAlign: 'left' }}>
                      <th style={{ padding: '8px 12px' }}>Item</th>
                      <th style={{ padding: '8px 12px' }}>Color</th>
                      <th style={{ padding: '8px 12px' }}>Pattern</th>
                      <th style={{ padding: '8px 12px' }}>Size</th>
                      <th style={{ padding: '8px 12px' }}>Qty</th>
                      <th style={{ padding: '8px 12px' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedItems(selectedOrder.items).map((item, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <td style={{ padding: '8px 12px', fontWeight: 600 }}>{item.productName || item.name || selectedOrder.productName}</td>
                        <td style={{ padding: '8px 12px' }}>{item.color || 'Default'}</td>
                        <td style={{ padding: '8px 12px' }}>{item.pattern || 'Standard'}</td>
                        <td style={{ padding: '8px 12px', fontWeight: 700 }}>{formatSizesSummary(item.sizes, item.size)}</td>
                        <td style={{ padding: '8px 12px' }}>{item.totalPieces || item.quantity || item.qty || 1} Pcs</td>
                        <td style={{ padding: '8px 12px', fontWeight: 600 }}>₹{Number(item.totalPrice || item.unitPrice || 0).toLocaleString('en-IN')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Custom Design Mockups (All 4 Sides) + PDF Export + Raw Artwork Downloads */}
            {parsedItems(selectedOrder.items).map((item, itemIdx) => {
              const placements = item.placements || {};
              const placedEntries = Object.entries(placements).filter(([, p]: [string, any]) => p && p.previewUrl);
              if (placedEntries.length === 0) return null;

              const tintHex = resolveFabricHex(item.color, item.colorHex);

              return (
                <div
                  key={`mockup-${itemIdx}`}
                  style={{
                    backgroundColor: '#FAF7F3',
                    border: '1px solid rgba(72, 39, 25, 0.16)',
                    borderRadius: '10px',
                    padding: '16px',
                    marginBottom: '24px'
                  }}
                >
                  {/* Header + Download PDF Button */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: '#482719' }}>
                        Custom T-Shirt Mockups (All 4 Sides) — {item.productName || item.name || selectedOrder.productName}
                      </h4>
                      <span style={{ fontSize: '11.5px', color: '#6E655F' }}>
                        Color: {item.color || 'White'} • {placedEntries.length} placement{placedEntries.length > 1 ? 's' : ''} applied
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDownloadMockupPdf(selectedOrder, item)}
                      disabled={isGeneratingPdf}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: '#482719',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '8px 14px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: isGeneratingPdf ? 'wait' : 'pointer',
                        opacity: isGeneratingPdf ? 0.7 : 1,
                      }}
                    >
                      <FileText size={14} />
                      <span>{isGeneratingPdf ? 'Generating PDF...' : 'Download All Sides (PDF)'}</span>
                    </button>
                  </div>

                  {/* 4-Side Visual Preview Grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                    {GARMENT_VIEWS.map((viewInfo) => {
                      const viewPlacements = placedEntries.filter(([k]) => PLACEMENT_REGIONS[k]?.view === viewInfo.key);
                      return (
                        <div
                          key={viewInfo.key}
                          style={{
                            backgroundColor: '#FFFFFF',
                            border: '1px solid #E5DFD7',
                            borderRadius: '8px',
                            padding: '8px',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                          }}
                        >
                          <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', backgroundColor: '#F7F4F0', borderRadius: '6px', overflow: 'hidden', isolation: 'isolate' }}>
                            <img
                              src={viewInfo.asset}
                              alt={viewInfo.label}
                              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                            />
                            {tintHex && tintHex !== '#FFFFFF' && (
                              <div
                                aria-hidden="true"
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  backgroundColor: tintHex,
                                  mixBlendMode: 'multiply',
                                  WebkitMaskImage: `url(${viewInfo.asset})`,
                                  maskImage: `url(${viewInfo.asset})`,
                                  WebkitMaskSize: 'contain',
                                  maskSize: 'contain',
                                  WebkitMaskRepeat: 'no-repeat',
                                  maskRepeat: 'no-repeat',
                                  WebkitMaskPosition: 'center',
                                  maskPosition: 'center',
                                  pointerEvents: 'none',
                                }}
                              />
                            )}
                            {viewPlacements.map(([pKey, pData]: [string, any]) => {
                              const region = PLACEMENT_REGIONS[pKey];
                              if (!region) return null;
                              return (
                                <div
                                  key={pKey}
                                  style={{
                                    position: 'absolute',
                                    left: `${region.xPct - region.wPct / 2}%`,
                                    top: `${region.yPct - region.hPct / 2}%`,
                                    width: `${region.wPct}%`,
                                    height: `${region.hPct}%`,
                                    transform: `translate(${Number(pData.x) || 0}%, ${Number(pData.y) || 0}%) scale(${Number(pData.scale) || 1}) rotate(${Number(pData.rotation) || 0}deg)`,
                                    pointerEvents: 'none',
                                  }}
                                >
                                  <img
                                    src={pData.previewUrl}
                                    alt={region.label}
                                    style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                                  />
                                </div>
                              );
                            })}
                          </div>
                          <span style={{ marginTop: '6px', fontSize: '11.5px', fontWeight: 700, color: '#482719' }}>
                            {viewInfo.label}
                          </span>
                          <span style={{ fontSize: '10.5px', color: '#77716D' }}>
                            {viewPlacements.length > 0
                              ? viewPlacements.map(([k]) => PLACEMENT_REGIONS[k]?.label || k).join(', ')
                              : 'No artwork'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Raw Customer Artwork Downloads */}
                  <div style={{ borderTop: '1px solid rgba(72, 39, 25, 0.12)', paddingTop: '12px' }}>
                    <h5 style={{ margin: '0 0 8px 0', fontSize: '12.5px', fontWeight: 700, color: '#482719', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <ImageIcon size={14} />
                      <span>Original Uploaded Artwork Files ({placedEntries.length})</span>
                    </h5>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                      {placedEntries.map(([pKey, pData]: [string, any]) => {
                        const label = PLACEMENT_REGIONS[pKey]?.label || pKey;
                        const scalePct = Math.round((Number(pData.scale) || 1) * 100);
                        const rotDeg = Math.round(Number(pData.rotation) || 0);
                        return (
                          <div
                            key={`raw-${pKey}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              backgroundColor: '#FFFFFF',
                              border: '1px solid #E5DFD7',
                              borderRadius: '8px',
                              padding: '8px 10px',
                              minWidth: '230px',
                            }}
                          >
                            <img
                              src={pData.previewUrl}
                              alt={label}
                              style={{ width: '44px', height: '44px', objectFit: 'contain', backgroundColor: '#F7F4F0', borderRadius: '4px', border: '1px solid #EFEAE4' }}
                            />
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: '12px', fontWeight: 700, color: '#2F2622' }}>{label}</div>
                              <div style={{ fontSize: '10.5px', color: '#77716D' }}>
                                Scale: {scalePct}%{rotDeg ? ` • Rot: ${rotDeg}°` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadRawArtwork(
                                    pData.previewUrl,
                                    `${selectedOrder.orderId || selectedOrder.id}_${pKey}`
                                  );
                                } catch (err) {
                                  console.error('Failed to download raw artwork:', err);
                                  alert('Failed to download raw artwork file. Please try again.');
                                }
                              }}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                backgroundColor: '#FAF7F3',
                                border: '1px solid rgba(72, 39, 25, 0.25)',
                                borderRadius: '5px',
                                padding: '5px 9px',
                                fontSize: '11px',
                                fontWeight: 600,
                                color: '#482719',
                                cursor: 'pointer',
                              }}
                              title={`Download raw image for ${label}`}
                            >
                              <Download size={12} />
                              <span>Download</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Customer Voice Note Player */}
            {selectedOrder && getOrderVoiceNote(selectedOrder) && (() => {
              const voice = getOrderVoiceNote(selectedOrder)!;
              return (
              <div style={{
                backgroundColor: '#F8F6F3',
                border: '1px solid rgba(140, 91, 69, 0.25)',
                borderRadius: '8px',
                padding: '16px',
                marginBottom: '24px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(140, 91, 69, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--color-primary, #8C5B45)'
                    }}>
                      <Mic size={15} />
                    </div>
                    <div>
                      <h4 style={{ margin: 0, fontSize: '13.5px', fontWeight: 700, color: 'var(--color-text-title)' }}>
                        Customer Voice Note
                      </h4>
                      <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                        Recorded by customer during checkout
                        {voice.duration ? ` (${Math.floor(voice.duration / 60)}:${(voice.duration % 60).toString().padStart(2, '0')})` : ''}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await downloadAudioFile(
                          voice.url,
                          `voicenote_${selectedOrder.orderId || selectedOrder.id}`
                        );
                      } catch (err) {
                        console.error('Failed to download voice note:', err);
                        alert('Failed to download customer voice note.');
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      color: 'var(--color-primary, #8C5B45)',
                      textDecoration: 'none',
                      padding: '4px 10px',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid rgba(140, 91, 69, 0.2)',
                      borderRadius: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <Download size={12} /> Download Audio
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                  <audio
                    controls
                    src={voice.url}
                    preload="metadata"
                    style={{ width: '100%', height: '40px', outline: 'none' }}
                  >
                    Your browser does not support the audio element.
                  </audio>
                </div>
              </div>
                );
              })()}

            {/* Notes Section */}
            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '13px', marginBottom: '6px', color: 'var(--color-text-title)' }}>
                Production & Order Notes:
              </label>
              <textarea
                rows={3}
                value={editNotes}
                onChange={e => setEditNotes(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  fontSize: '13px',
                  borderRadius: '6px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface-beige)',
                  color: 'var(--color-text-title)',
                  outline: 'none',
                  resize: 'vertical',
                  boxSizing: 'border-box',
                }}
                placeholder="Enter internal production or customer notes..."
              />
            </div>

            {/* Footer Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
              <button
                type="button"
                className="erp-btn-secondary"
                onClick={() => setSelectedOrder(null)}
                style={{ padding: '8px 16px', cursor: 'pointer' }}
              >
                Close
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={handleSaveOrderUpdates}
                className="erp-btn-primary"
                style={{ padding: '8px 20px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Save size={14} />
                <span>{updating ? 'Saving Changes...' : 'Save Order Details'}</span>
              </button>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}

export default OrdersPage;
