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

interface OrderItem {
  id: string;
  type: 'MEDICATION' | 'LAB_INVESTIGATION' | 'IMAGING_RADIOLOGY' | 'NURSING_CARE' | 'CLINICAL_MONITORING';
  title: string;
  dosageOrProtocol: string;
  route?: string;
  priority: 'STAT_EMERGENCY' | 'URGENT' | 'ROUTINE';
  clinicalRationale: string;
}

interface OrderSet {
  id: string;
  bundleCode: string;
  title: string;
  clinicalDomain: string;
  evidenceSource: string;
  version: string;
  status: 'DRAFT' | 'PEER_REVIEW' | 'SUPERINTENDENT_APPROVED' | 'PUBLISHED_BROADCASTED';
  leadAuthorDoctor: string;
  targetAcuity: string;
  subscribedHospitalCount: number;
  medicalSuperintendentSignoff?: {
    approvedBy: string;
    designation: string;
    signedAt: string;
    digitalSignatureHash: string;
  };
  orders: OrderItem[];
}

export const ClinicalOrderSetPublisherView: React.FC = () => {
  const [orderSets, setOrderSets] = useState<OrderSet[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadOrderSets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/compliance/order-sets');
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        setError(json?.message || `Failed to load order sets (HTTP ${res.status}).`);
        setOrderSets([]);
        return;
      }
      const list = json.data as OrderSet[];
      setOrderSets(list);
      if (list.length > 0 && !list.some((s) => s.id === selectedSetId)) {
        setSelectedSetId(list[0]!.id);
      }
    } catch {
      setError('Unable to reach clinical order set registry API.');
      setOrderSets([]);
    } finally {
      setLoading(false);
    }
  }, [selectedSetId]);

  useEffect(() => {
    void loadOrderSets();
  }, [loadOrderSets]);

  const selectedSet = orderSets.find((s) => s.id === selectedSetId) || orderSets[0] || null;

  const handleSignoffAndPublish = async (set: OrderSet) => {
    setBusy(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/compliance/order-sets/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: set.id,
          approvedBy: 'Authorized Medical Superintendent',
          designation: 'Medical Superintendent'
        })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.message || `Publish failed (HTTP ${res.status}).`);
        return;
      }
      setToastMessage(`Order set ${set.bundleCode} signed and published via backend registry.`);
      await loadOrderSets();
    } catch {
      setError('Network error while publishing order set.');
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcastToTenants = async (set: OrderSet) => {
    setBusy(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/compliance/order-sets/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: set.id })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setError(json?.message || `Broadcast failed (HTTP ${res.status}).`);
        return;
      }
      setToastMessage(json?.data?.message || `Broadcast request logged for ${set.title}.`);
      await loadOrderSets();
    } catch {
      setError('Network error while broadcasting order set.');
    } finally {
      setBusy(false);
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
          <button onClick={() => setToastMessage(null)} style={{ background: 'transparent', border: 'none', color: '#FFF', cursor: 'pointer', fontWeight: 'bold' }}>✕</button>
        </div>
      )}

      {error && (
        <div style={{ padding: '12px 18px', backgroundColor: 'rgba(239,68,68,0.15)', border: '1px solid #EF4444', color: '#FCA5A5', borderRadius: '8px', fontSize: '0.88rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadOrderSets()}>Retry</Button>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0F172A', padding: '24px 28px', borderRadius: '12px', border: '1px solid #1E293B', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '1.4rem' }}>📋</span>
            <h2 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.35rem', fontWeight: 700 }}>Central Clinical Order Set Publisher</h2>
            <Badge variant="warning">API-Wired • In-Memory Registry</Badge>
          </div>
          <p style={{ margin: 0, color: '#94A3B8', fontSize: '0.88rem' }}>
            Loads order sets directly from <code>/api/v1/compliance/order-sets</code>. Real multi-tenant PostgreSQL persistence for order-set distribution is pending pilot governance.
          </p>
        </div>

        {selectedSet && (
          <div style={{ display: 'flex', gap: '10px' }}>
            {selectedSet.status !== 'PUBLISHED_BROADCASTED' ? (
              <Button variant="primary" disabled={busy} onClick={() => void handleSignoffAndPublish(selectedSet)}>
                Medical Superintendent Sign-Off
              </Button>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={() => void handleBroadcastToTenants(selectedSet)}>
                Sync to EMRs ({selectedSet.subscribedHospitalCount})
              </Button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <Card style={{ padding: '40px', textAlign: 'center', color: '#94A3B8', backgroundColor: '#0F172A' }}>Loading clinical order sets…</Card>
      ) : orderSets.length === 0 ? (
        <Card style={{ padding: '40px', textAlign: 'center', color: '#94A3B8', backgroundColor: '#0F172A' }}>No clinical order sets returned by the registry.</Card>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
            {orderSets.map((set) => {
              const isSelected = selectedSet?.id === set.id;
              return (
                <div
                  key={set.id}
                  onClick={() => setSelectedSetId(set.id)}
                  style={{
                    backgroundColor: isSelected ? 'rgba(56, 189, 248, 0.1)' : '#0F172A',
                    border: isSelected ? '1.5px solid #38BDF8' : '1px solid #1E293B',
                    borderRadius: '10px',
                    padding: '18px',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#38BDF8' }}>{set.bundleCode}</span>
                    <Badge variant={set.status === 'PUBLISHED_BROADCASTED' ? 'success' : 'warning'}>{set.status}</Badge>
                  </div>
                  <div style={{ color: '#F8FAFC', fontWeight: 700, fontSize: '0.98rem', marginBottom: '6px' }}>{set.title}</div>
                  <div style={{ fontSize: '0.78rem', color: '#94A3B8', marginBottom: '10px' }}>{set.clinicalDomain} • {set.version}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748B' }}>
                    <span>Subscribed: {set.subscribedHospitalCount}</span>
                    <span>{set.orders.length} Items</span>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedSet && (
            <Card style={{ padding: '24px', backgroundColor: '#0F172A', border: '1px solid #1E293B' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
                    <h3 style={{ margin: 0, color: '#F8FAFC', fontSize: '1.2rem', fontWeight: 700 }}>
                      {selectedSet.title} ({selectedSet.bundleCode})
                    </h3>
                    <Badge variant="primary">{selectedSet.targetAcuity}</Badge>
                  </div>
                  <div style={{ color: '#94A3B8', fontSize: '0.85rem' }}>Evidence Source: <strong>{selectedSet.evidenceSource}</strong></div>
                  <div style={{ color: '#64748B', fontSize: '0.8rem', marginTop: '4px' }}>Lead Author: {selectedSet.leadAuthorDoctor}</div>
                </div>

                {selectedSet.medicalSuperintendentSignoff && (
                  <div style={{ backgroundColor: '#1E293B', border: '1px solid #10B981', borderRadius: '8px', padding: '10px 14px', textAlign: 'right' }}>
                    <div style={{ fontSize: '0.75rem', color: '#10B981', fontWeight: 700 }}>SIGNED RECORD</div>
                    <div style={{ fontSize: '0.82rem', color: '#F8FAFC', fontWeight: 600 }}>{selectedSet.medicalSuperintendentSignoff.approvedBy}</div>
                    <div style={{ fontSize: '0.72rem', color: '#64748B', fontFamily: 'monospace' }}>Hash: {selectedSet.medicalSuperintendentSignoff.digitalSignatureHash?.slice(0, 16)}...</div>
                  </div>
                )}
              </div>

              <TableContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Type</TableHead>
                      <TableHead>Clinical Order Item</TableHead>
                      <TableHead>Dosage / Protocol</TableHead>
                      <TableHead>Route</TableHead>
                      <TableHead>Priority</TableHead>
                      <TableHead>Evidence Rationale</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selectedSet.orders.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell><Badge variant="neutral">{order.type.replace('_', ' ')}</Badge></TableCell>
                        <TableCell style={{ fontWeight: 600, color: '#F8FAFC' }}>{order.title}</TableCell>
                        <TableCell style={{ color: '#CBD5E1', fontSize: '0.84rem' }}>{order.dosageOrProtocol}</TableCell>
                        <TableCell style={{ color: '#94A3B8', fontSize: '0.82rem' }}>{order.route || 'N/A'}</TableCell>
                        <TableCell><Badge variant={order.priority === 'STAT_EMERGENCY' ? 'danger' : 'warning'}>{order.priority.replace('_', ' ')}</Badge></TableCell>
                        <TableCell style={{ fontSize: '0.8rem', color: '#6EE7B7', maxWidth: '240px' }}>{order.clinicalRationale}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
