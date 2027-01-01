import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, Badge, TableContainer, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@docsearch/ui-kit';
import { secureFetch } from '../../services/api-client.js';

interface GstEInvoice {
  id: string;
  invoiceNumber: string;
  partnerName: string;
  gstin: string;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalAmount: number;
  irnStatus: 'GOVT_IRP_ACKNOWLEDGED' | 'PENDING_IRP_SYNC';
  irnNumber: string | null;
  issuedDate: string;
}

const fmtInr = (n: number) => `₹ ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const GstEInvoicingReconcilerView: React.FC = () => {
  const [invoices, setInvoices] = useState<GstEInvoice[]>([]);
  const [irpConfigured, setIrpConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/company/finance/gst-invoices');
      const json = (await res.json()) as {
        success?: boolean;
        irpConfigured?: boolean;
        data?: GstEInvoice[];
        error?: { message?: string };
      };
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || `Failed to load GST invoices (HTTP ${res.status})`);
      }
      setIrpConfigured(Boolean(json.irpConfigured));
      setInvoices(Array.isArray(json.data) ? json.data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load GST invoice ledger.');
      setInvoices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  const handleSubmitIrp = async (inv: GstEInvoice) => {
    setSubmittingId(inv.id);
    setError(null);
    setNotice(null);
    try {
      const res = await secureFetch(`/api/v1/company/finance/gst-invoices/${encodeURIComponent(inv.id)}/submit-irp`, {
        method: 'POST'
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message?: string };
      if (!res.ok) {
        throw new Error(json?.error?.message || json?.message || `IRP submission rejected (HTTP ${res.status})`);
      }
      setNotice(`IRP submission acknowledged for ${inv.invoiceNumber}.`);
      await loadInvoices();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit invoice to GST IRP.');
    } finally {
      setSubmittingId(null);
    }
  };

  const totals = useMemo(() => {
    const totalTax = invoices.reduce((s, i) => s + i.cgst + i.sgst + i.igst, 0);
    const ackCount = invoices.filter((i) => i.irnStatus === 'GOVT_IRP_ACKNOWLEDGED').length;
    const pendingCount = invoices.length - ackCount;
    return { totalTax, ackCount, pendingCount };
  }, [invoices]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            Automated GST E-Invoicing & GSTR-1 Tax Reconciler
          </h2>
          <Badge variant={irpConfigured ? 'success' : 'warning'}>
            {irpConfigured ? 'LIVE GSP/IRP CONFIGURED' : 'PENDING_IRP_SYNC — Live GSP/IRP Not Configured'}
          </Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          Backed by live company invoice ledger. Real IRN generation requires GST_IRP_BASE_URL and GST_IRP_AUTH_TOKEN.
        </p>
      </div>

      {error && (
        <div role="alert" style={{ backgroundColor: 'rgba(239,68,68,0.12)', border: '1px solid #ef4444', borderRadius: '10px', padding: '12px 16px', color: '#fca5a5', fontSize: '0.875rem' }}>
          {error}
        </div>
      )}
      {notice && (
        <div style={{ backgroundColor: 'rgba(16,185,129,0.15)', border: '1px solid #10B981', borderRadius: '10px', padding: '12px 16px', color: '#A7F3D0', fontSize: '0.875rem' }}>
          {notice}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>TOTAL GST ON LEDGER</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#10B981', marginTop: '2px' }}>{fmtInr(totals.totalTax)}</div>
        </div>
        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>IRP ACKNOWLEDGED</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#38BDF8', marginTop: '2px' }}>{totals.ackCount}</div>
        </div>
        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>PENDING IRP SYNC</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#FCD34D', marginTop: '2px' }}>{totals.pendingCount}</div>
        </div>
      </div>

      <Card title="B2B Tax Invoices & IRP Status" padding="none">
        <TableContainer style={{ border: 'none', borderRadius: '0' }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice # & Partner</TableHead>
                <TableHead>GSTIN</TableHead>
                <TableHead>Taxable Value</TableHead>
                <TableHead>GST Split</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>IRN Status</TableHead>
                <TableHead style={{ textAlign: 'right' }}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={7} style={{ textAlign: 'center', padding: '32px' }}>Loading live invoice records...</TableCell></TableRow>
              ) : invoices.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} style={{ textAlign: 'center', padding: '40px 24px', color: '#94A3B8' }}>
                    <strong style={{ color: '#F8FAFC', display: 'block', marginBottom: '6px' }}>No B2B Invoices Found</strong>
                    <span style={{ fontSize: '0.8125rem' }}>
                      In Free Subscription-Less Mode, zero SaaS subscription invoices are generated unless explicitly billed.
                    </span>
                  </TableCell>
                </TableRow>
              ) : (
                invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell>
                      <strong>{inv.invoiceNumber}</strong>
                      <span style={{ fontSize: '0.75rem', color: '#94A3B8', display: 'block' }}>{inv.partnerName}</span>
                    </TableCell>
                    <TableCell style={{ fontFamily: 'monospace', fontSize: '0.8125rem' }}>{inv.gstin}</TableCell>
                    <TableCell>{fmtInr(inv.taxableAmount)}</TableCell>
                    <TableCell style={{ fontSize: '0.75rem' }}>
                      <div>CGST: {fmtInr(inv.cgst)}</div>
                      <div>SGST: {fmtInr(inv.sgst)}</div>
                      {inv.igst > 0 && <div>IGST: {fmtInr(inv.igst)}</div>}
                    </TableCell>
                    <TableCell style={{ fontWeight: 800, color: '#10B981' }}>{fmtInr(inv.totalAmount)}</TableCell>
                    <TableCell>
                      <Badge variant={inv.irnStatus === 'GOVT_IRP_ACKNOWLEDGED' ? 'success' : 'warning'}>
                        {inv.irnStatus}
                      </Badge>
                      {inv.irnNumber && (
                        <span style={{ display: 'block', fontSize: '0.625rem', fontFamily: 'monospace', color: '#94A3B8' }}>
                          {inv.irnNumber}
                        </span>
                      )}
                    </TableCell>
                    <TableCell style={{ textAlign: 'right' }}>
                      {inv.irnStatus === 'PENDING_IRP_SYNC' ? (
                        <button
                          type="button"
                          disabled={submittingId === inv.id}
                          onClick={() => void handleSubmitIrp(inv)}
                        >
                          {submittingId === inv.id ? 'Submitting...' : 'Submit to IRP'}
                        </button>
                      ) : (
                        <span style={{ color: '#10B981', fontSize: '0.75rem', fontWeight: 700 }}>Acknowledged</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>
    </div>
  );
};
