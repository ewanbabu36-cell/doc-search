import React, { useState, useEffect, useCallback } from 'react';
import {
  Card,
  Badge,
  Button,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell
} from '@docsearch/ui-kit';
import { secureFetch } from '../../services/api-client.js';

interface DiscrepancyItem {
  discrepancyId: string;
  poNumber: string;
  grnNumber: string;
  invoiceNumber: string;
  vendorName: string;
  itemName: string;
  sku: string;
  poQuantity: number;
  poUnitPrice: number;
  poTotal: number;
  grnQuantity: number;
  billedQuantity: number;
  billedUnitPrice: number;
  billedTotal: number;
  varianceAmount: number;
  variancePercent: number;
  exceptionType: 'PRICE_VARIANCE' | 'QUANTITY_MISMATCH' | 'DUPLICATE_INVOICE_SUBMISSION' | 'UNAUTHORIZED_SUBSTITUTION';
  toleranceStatus: 'WITHIN_TOLERANCE' | 'EXCEEDS_TOLERANCE';
  resolutionStatus: 'PENDING_REVIEW' | 'AUTO_APPROVED' | 'MANUAL_APPROVED' | 'REJECTED_CREDIT_NOTE_RAISED';
  reviewNotes?: string;
  creditNoteReference?: string;
}

interface RopItem {
  sku: string;
  itemName: string;
  category: string;
  currentStock: number;
  dailyVelocity: number;
  leadTimeDays: number;
  safetyStock: number;
  reorderPoint: number;
  recommendedOrderQty: number;
  preferredVendor: string;
  status: 'SUFFICIENT' | 'REORDER_TRIGGERED' | 'CRITICAL_STOCKOUT';
}

export const ThreeWayPoMatchingEngineView: React.FC = () => {
  const [discrepancies, setDiscrepancies] = useState<DiscrepancyItem[]>([]);
  const [ropItems, setRopItems] = useState<RopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'MATCHING' | 'ROP_INVENTORY'>('MATCHING');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [discRes, ropRes] = await Promise.all([
        secureFetch('/api/v1/supply-chain/matching/discrepancies'),
        secureFetch('/api/v1/supply-chain/rop/alerts')
      ]);
      const discJson = await discRes.json().catch(() => null);
      const ropJson = await ropRes.json().catch(() => null);
      if (!discRes.ok || !discJson?.success) {
        setError(discJson?.message || `Failed to load 3-way PO discrepancies (HTTP ${discRes.status}).`);
        setDiscrepancies([]);
      } else {
        setDiscrepancies(Array.isArray(discJson.data) ? discJson.data : []);
      }
      if (!ropRes.ok || !ropJson?.success) {
        setRopItems([]);
      } else {
        setRopItems(Array.isArray(ropJson.data) ? ropJson.data : []);
      }
    } catch {
      setError('Unable to reach supply-chain matching API.');
      setDiscrepancies([]);
      setRopItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const pendingCount = discrepancies.filter((d) => d.resolutionStatus === 'PENDING_REVIEW').length;
  const totalVarianceAtRisk = discrepancies
    .filter((d) => d.resolutionStatus === 'PENDING_REVIEW')
    .reduce((sum, d) => sum + Number(d.varianceAmount || 0), 0);
  const autoClearedCount = discrepancies.filter((d) => d.resolutionStatus === 'AUTO_APPROVED').length;
  const autoClearedRate = discrepancies.length > 0 ? `${((autoClearedCount / discrepancies.length) * 100).toFixed(1)}%` : '—';
  const healthyRopCount = ropItems.filter((r) => r.status === 'SUFFICIENT').length;
  const stockHealthRate = ropItems.length > 0 ? `${((healthyRopCount / ropItems.length) * 100).toFixed(1)}%` : '—';

  const handleReconcile = async (item: DiscrepancyItem, action: 'APPROVE_UNDER_TOLERANCE' | 'REJECT_RAISE_CDN') => {
    setBusyId(item.discrepancyId);
    setToastMessage(null);
    try {
      const res = await secureFetch('/api/v1/supply-chain/matching/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discrepancyId: item.discrepancyId,
          action,
          notes: action === 'APPROVE_UNDER_TOLERANCE' ? 'Approved under tolerance override' : 'Rejected with credit note request'
        })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.message || `Reconciliation failed (HTTP ${res.status}).`);
        return;
      }
      setToastMessage(json?.data?.message || `Updated discrepancy ${item.discrepancyId}.`);
      await loadData();
    } catch {
      setError('Network error while reconciling discrepancy.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTriggerAutoPo = async (item: RopItem) => {
    setBusyId(item.sku);
    setToastMessage(null);
    try {
      const res = await secureFetch('/api/v1/supply-chain/rop/auto-po', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: item.sku })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.message || `Auto-PO failed (HTTP ${res.status}).`);
        return;
      }
      setToastMessage(json?.data?.message || `Triggered purchase order for ${item.sku}.`);
      await loadData();
    } catch {
      setError('Network error while triggering Auto-PO.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {toastMessage && (
        <div
          style={{
            padding: '12px 18px',
            backgroundColor: '#059669',
            color: '#FFFFFF',
            borderRadius: '8px',
            fontWeight: 600,
            fontSize: '0.9rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <span>{toastMessage}</span>
          <button onClick={() => setToastMessage(null)} style={{ background: 'transparent', border: 'none', color: '#FFF', cursor: 'pointer', fontWeight: 'bold' }}>
            ✕
          </button>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: '12px 18px',
            backgroundColor: 'rgba(239,68,68,0.15)',
            border: '1px solid #EF4444',
            color: '#FCA5A5',
            borderRadius: '8px',
            fontSize: '0.88rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <span>{error}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadData()}>Retry</Button>
        </div>
      )}

      {/* Header Banner */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: '#0F172A',
          padding: '24px 28px',
          borderRadius: '12px',
          border: '1px solid #1E293B',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '1.4rem' }}>⚖️</span>
            <h2 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.35rem', fontWeight: 700 }}>
              3-Way PO Matching & Reorder Point (ROP) Engine
            </h2>
            <Badge variant="success">PostgreSQL 18 Live</Badge>
          </div>
          <p style={{ margin: 0, color: '#94A3B8', fontSize: '0.88rem' }}>
            Tenant-scoped reconciliation of Purchase Orders, GRNs, and Vendor Tax Invoices persisted under PostgreSQL RLS.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setSubTab('MATCHING')}
            style={{
              backgroundColor: subTab === 'MATCHING' ? '#0284C7' : '#1E293B',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 16px',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer'
            }}
          >
            3-Way Matching ({pendingCount})
          </button>
          <button
            onClick={() => setSubTab('ROP_INVENTORY')}
            style={{
              backgroundColor: subTab === 'ROP_INVENTORY' ? '#0284C7' : '#1E293B',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '6px',
              padding: '8px 16px',
              fontWeight: 600,
              fontSize: '0.85rem',
              cursor: 'pointer'
            }}
          >
            ROP Inventory ({ropItems.length})
          </button>
        </div>
      </div>

      {/* KPI Tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px' }}>
        <Card style={{ padding: '20px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem', fontWeight: 600, textTransform: 'uppercase' }}>Pending Matching Exceptions</div>
          <div style={{ color: '#F59E0B', fontSize: '1.6rem', fontWeight: 700, marginTop: '8px' }}>{loading ? '…' : `${pendingCount} Discrepancies`}</div>
        </Card>
        <Card style={{ padding: '20px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem', fontWeight: 600, textTransform: 'uppercase' }}>Variance Value At Risk</div>
          <div style={{ color: '#EF4444', fontSize: '1.6rem', fontWeight: 700, marginTop: '8px' }}>{loading ? '…' : `₹${totalVarianceAtRisk.toLocaleString('en-IN')}`}</div>
        </Card>
        <Card style={{ padding: '20px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem', fontWeight: 600, textTransform: 'uppercase' }}>Auto-Cleared Rate</div>
          <div style={{ color: '#10B981', fontSize: '1.6rem', fontWeight: 700, marginTop: '8px' }}>{loading ? '…' : autoClearedRate}</div>
        </Card>
        <Card style={{ padding: '20px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <div style={{ color: '#94A3B8', fontSize: '0.82rem', fontWeight: 600, textTransform: 'uppercase' }}>Sufficient Stock Ratio</div>
          <div style={{ color: '#38BDF8', fontSize: '1.6rem', fontWeight: 700, marginTop: '8px' }}>{loading ? '…' : stockHealthRate}</div>
        </Card>
      </div>

      {/* Main Table */}
      {subTab === 'MATCHING' ? (
        <Card style={{ padding: '24px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <h3 style={{ margin: '0 0 16px 0', color: '#F8FAFC', fontSize: '1.15rem', fontWeight: 700 }}>3-Way Purchase Order Line-Item Audit Desk</h3>
          {loading ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>Loading discrepancies from PostgreSQL…</div>
          ) : discrepancies.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>No PO/GRN/invoice discrepancies recorded for this tenant yet.</div>
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>PO / GRN / Invoice</TableHead>
                    <TableHead>Vendor & Item</TableHead>
                    <TableHead>PO (Qty × Rate)</TableHead>
                    <TableHead>GRN Received</TableHead>
                    <TableHead>Billed (Qty × Rate)</TableHead>
                    <TableHead>Variance %</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {discrepancies.map((item) => (
                    <TableRow key={item.discrepancyId}>
                      <TableCell>
                        <div style={{ fontWeight: 600, color: '#38BDF8' }}>{item.poNumber}</div>
                        <div style={{ fontSize: '0.78rem', color: '#94A3B8' }}>GRN: {item.grnNumber}</div>
                        <div style={{ fontSize: '0.78rem', color: '#CBD5E1' }}>INV: {item.invoiceNumber}</div>
                      </TableCell>
                      <TableCell>
                        <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{item.itemName}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748B' }}>{item.vendorName}</div>
                        {item.reviewNotes && <div style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '4px' }}>{item.reviewNotes}</div>}
                      </TableCell>
                      <TableCell style={{ fontFamily: 'monospace', color: '#CBD5E1' }}>
                        {item.poQuantity} × ₹{Number(item.poUnitPrice).toFixed(2)}
                        <div style={{ fontWeight: 600, color: '#F1F5F9' }}>= ₹{Number(item.poTotal).toLocaleString('en-IN')}</div>
                      </TableCell>
                      <TableCell style={{ fontFamily: 'monospace' }}>
                        <span style={{ fontWeight: 600, color: item.grnQuantity < item.poQuantity ? '#EF4444' : '#10B981' }}>{item.grnQuantity} units</span>
                      </TableCell>
                      <TableCell style={{ fontFamily: 'monospace', color: '#CBD5E1' }}>
                        {item.billedQuantity} × ₹{Number(item.billedUnitPrice).toFixed(2)}
                        <div style={{ fontWeight: 600, color: '#F1F5F9' }}>= ₹{Number(item.billedTotal).toLocaleString('en-IN')}</div>
                      </TableCell>
                      <TableCell>
                        <span style={{ fontWeight: 700, color: item.toleranceStatus === 'WITHIN_TOLERANCE' ? '#10B981' : '#EF4444' }}>
                          {Number(item.variancePercent).toFixed(2)}% (₹{Number(item.varianceAmount).toLocaleString('en-IN')})
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={item.resolutionStatus === 'AUTO_APPROVED' || item.resolutionStatus === 'MANUAL_APPROVED' ? 'success' : item.resolutionStatus === 'REJECTED_CREDIT_NOTE_RAISED' ? 'danger' : 'warning'}>
                          {item.resolutionStatus.replace(/_/g, ' ')}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {item.resolutionStatus === 'PENDING_REVIEW' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <Button variant="primary" disabled={busyId === item.discrepancyId} onClick={() => void handleReconcile(item, 'APPROVE_UNDER_TOLERANCE')} style={{ fontSize: '0.75rem', padding: '4px 8px' }}>
                              ✓ Approve
                            </Button>
                            <Button variant="danger" disabled={busyId === item.discrepancyId} onClick={() => void handleReconcile(item, 'REJECT_RAISE_CDN')} style={{ fontSize: '0.75rem', padding: '4px 8px' }}>
                              ✕ Reject & CDN
                            </Button>
                          </div>
                        ) : item.creditNoteReference ? (
                          <span style={{ fontSize: '0.78rem', color: '#EF4444', fontWeight: 600 }}>CDN: {item.creditNoteReference}</span>
                        ) : (
                          <span style={{ fontSize: '0.78rem', color: '#10B981', fontWeight: 600 }}>Cleared</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Card>
      ) : (
        <Card style={{ padding: '24px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
          <h3 style={{ margin: '0 0 16px 0', color: '#F8FAFC', fontSize: '1.15rem', fontWeight: 700 }}>Automated Reorder Point (ROP) Inventory Alerts</h3>
          {loading ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>Loading ROP alerts from PostgreSQL…</div>
          ) : ropItems.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#94A3B8' }}>No ROP inventory items configured for this tenant yet.</div>
          ) : (
            <TableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Formulary Item</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Current Stock</TableHead>
                    <TableHead>Daily Velocity</TableHead>
                    <TableHead>Lead Time & Safety Stock</TableHead>
                    <TableHead>ROP Threshold</TableHead>
                    <TableHead>Preferred Vendor</TableHead>
                    <TableHead>Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ropItems.map((item) => (
                    <TableRow key={item.sku}>
                      <TableCell>
                        <div style={{ fontWeight: 600, color: '#F8FAFC' }}>{item.itemName}</div>
                        <div style={{ fontSize: '0.78rem', color: '#64748B' }}>{item.sku}</div>
                      </TableCell>
                      <TableCell><Badge variant="neutral">{item.category.replace('_', ' ')}</Badge></TableCell>
                      <TableCell style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        <span style={{ color: item.status === 'CRITICAL_STOCKOUT' ? '#EF4444' : item.status === 'REORDER_TRIGGERED' ? '#F59E0B' : '#10B981' }}>
                          {item.currentStock} units
                        </span>
                      </TableCell>
                      <TableCell style={{ fontFamily: 'monospace', color: '#CBD5E1' }}>{item.dailyVelocity} units/day</TableCell>
                      <TableCell style={{ fontSize: '0.8rem', color: '#94A3B8' }}>
                        <div>Lead Time: {item.leadTimeDays} days</div>
                        <div>Safety Stock: {item.safetyStock} units</div>
                      </TableCell>
                      <TableCell style={{ fontFamily: 'monospace', fontWeight: 700, color: '#38BDF8' }}>{item.reorderPoint} units</TableCell>
                      <TableCell style={{ fontSize: '0.82rem', color: '#CBD5E1' }}>{item.preferredVendor}</TableCell>
                      <TableCell>
                        {item.status !== 'SUFFICIENT' ? (
                          <Button variant="primary" disabled={busyId === item.sku} onClick={() => void handleTriggerAutoPo(item)} style={{ fontSize: '0.78rem', padding: '6px 12px' }}>
                            Trigger Auto-PO ({item.recommendedOrderQty})
                          </Button>
                        ) : (
                          <span style={{ fontSize: '0.8rem', color: '#10B981', fontWeight: 600 }}>Healthy</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Card>
      )}
    </div>
  );
};
