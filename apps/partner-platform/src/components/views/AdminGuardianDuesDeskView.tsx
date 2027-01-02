import React, { useEffect, useState, useCallback } from 'react';
import { secureFetch } from '../../services/api-client.js';

interface PendingDueRow {
  patientId: string;
  patientName: string;
  mrn: string | null;
  unbilledTotal: number;
  invoicedTotal: number;
  totalPaid: number;
  invoiceDueTotal: number;
  balanceDue: number;
  pricePending: boolean;
  departmentTotals: Record<string, number>;
  openChargeCount: number;
  invoiceCount: number;
  guardianName: string | null;
  guardianRelationship: string | null;
  guardianPhone: string | null;
  lastCall: {
    callStatus: string;
    timestamp: string | null;
    notes: string;
    actorId: string;
  } | null;
}

interface LedgerResponse {
  patient: { id: string; fullName: string; mrn: string };
  guardianContacts: Array<{ id: string; name: string; relationship: string; phone: string; isPrimary: boolean }>;
  departmentSummary: Array<{ department: string; unbilledAmount: number; invoicedAmount: number; totalAmount: number; itemCount: number }>;
  unbilledCharges: Array<{
    chargeId: string;
    chargeNumber: string;
    department: string;
    status: string;
    grandTotal: number;
    capturedBy: string;
    capturedAt: string;
    pricePending: boolean;
    items: Array<{
      id: string;
      description: string;
      quantity: number;
      unitPrice: number;
      netAmount: number;
      pricePending: boolean;
    }>;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    status: string;
    totalAmount: number;
    paidAmount: number;
    dueAmount: number;
    issuedAt: string;
    items: Array<{ id: string; description: string; department: string; quantity: number; unitPrice: number; netAmount: number }>;
  }>;
  payments: Array<{
    id: string;
    paymentNumber: string;
    receiptNumber: string | null;
    amount: number;
    paymentMethod: string;
    receivedBy: string;
    receivedAt: string;
    status: string;
  }>;
  guardianCallLogs: Array<{
    id: string;
    callStatus: string;
    contactName: string | null;
    contactPhone: string | null;
    pendingAmountSnapshot: number;
    promisedAmount: number | null;
    promisedAt: string | null;
    notes: string;
    timestamp: string;
    actorId: string;
  }>;
  totals: {
    unbilledTotal: number;
    invoicedTotal: number;
    grandTotal: number;
    totalPaid: number;
    invoiceDueTotal: number;
    balanceDue: number;
    hasPendingTariff: boolean;
    currency: string;
  };
}

const DEPT_LABELS: Record<string, string> = {
  ICU: 'ICU / Ventilator',
  PHARMACY: 'Pharmacy',
  LAB: 'Pathology Lab',
  RADIOLOGY: 'Radiology / Imaging',
  OT: 'Operation Theatre',
  BLOOD_BANK: 'Blood Bank',
  EMERGENCY: 'Emergency',
  DIETARY: 'Dietary',
  BED_CHARGES: 'Ward / Bed',
  NURSING: 'Nursing Care',
  CONSULTATION: 'Doctor Consultation',
  IPD: 'Inpatient (IPD)',
  GENERAL: 'General'
};

const formatInr = (amt: number) => `₹${Number(amt || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const AdminGuardianDuesDeskView: React.FC<{ onGoToCashier?: () => void }> = ({ onGoToCashier }) => {
  const [dues, setDues] = useState<PendingDueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [callStatus, setCallStatus] = useState<'CALLED_INFORMED' | 'NO_ANSWER' | 'CALLBACK_REQUESTED' | 'PROMISED_TO_PAY' | 'WHATSAPP_SENT'>('CALLED_INFORMED');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [promisedAmount, setPromisedAmount] = useState('');
  const [callNotes, setCallNotes] = useState('');
  const [savingCall, setSavingCall] = useState(false);
  const [callFeedback, setCallFeedback] = useState<string | null>(null);

  // Quick Department Charge Posting Form (for ICU / Pharmacy / Lab / OT / Ward)
  const [showChargeForm, setShowChargeForm] = useState(false);
  const [chgDept, setChgDept] = useState('ICU');
  const [chgDesc, setChgDesc] = useState('');
  const [chgQty, setChgQty] = useState('1');
  const [chgPrice, setChgPrice] = useState('');
  const [savingCharge, setSavingCharge] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/partner/billing/admin/pending-dues');
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json?.error?.message || json?.message || `Failed to load pending dues (HTTP ${res.status}).`);
        setDues([]);
      } else {
        setDues(Array.isArray(json.data) ? json.data : []);
      }
    } catch {
      setError('Unable to reach Billing API Gateway.');
      setDues([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLedger = useCallback(async (patientId: string) => {
    setSelectedPatientId(patientId);
    setLedgerLoading(true);
    setCallFeedback(null);
    try {
      const res = await secureFetch(`/api/v1/partner/billing/patients/${patientId}/consolidated-ledger`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setLedger(json.data as LedgerResponse);
        const primary = (json.data as LedgerResponse).guardianContacts?.[0];
        setContactName(primary?.name || (json.data as LedgerResponse).patient.fullName || '');
        setContactPhone(primary?.phone || '');
      } else {
        setLedger(null);
        setCallFeedback(json?.error?.message || 'Could not load consolidated bill.');
      }
    } catch {
      setLedger(null);
      setCallFeedback('Network error loading patient ledger.');
    } finally {
      setLedgerLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleLogCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger || !contactName.trim() || !contactPhone.trim()) return;
    setSavingCall(true);
    setCallFeedback(null);
    try {
      const res = await secureFetch(`/api/v1/partner/billing/patients/${ledger.patient.id}/guardian-call-log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactName: contactName.trim(),
          contactPhone: contactPhone.trim(),
          callStatus,
          pendingAmountSnapshot: ledger.totals.balanceDue,
          promisedAmount: promisedAmount ? Number(promisedAmount) : undefined,
          notes: callNotes.trim() || undefined
        })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setCallFeedback('Guardian call logged immutably in billing audit trail.');
        setCallNotes('');
        setPromisedAmount('');
        await loadLedger(ledger.patient.id);
        await loadQueue();
      } else {
        setCallFeedback(json?.error?.message || 'Failed to log call.');
      }
    } catch {
      setCallFeedback('Network error saving guardian call log.');
    } finally {
      setSavingCall(false);
    }
  };

  const handlePostDeptCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledger || !chgDesc.trim()) return;
    setSavingCharge(true);
    setCallFeedback(null);
    try {
      const endpoint = chgDept === 'ICU'
        ? '/api/v1/partner/smart-icu/charges'
        : '/api/v1/partner/billing/charges';
      const qtyNum = Math.max(1, Number(chgQty) || 1);
      const unitNum = chgPrice !== '' ? Number(chgPrice) : undefined;

      const payload = chgDept === 'ICU'
        ? {
            patientId: ledger.patient.id,
            items: [{ description: chgDesc.trim(), quantity: qtyNum, unitPrice: unitNum }]
          }
        : {
            patientId: ledger.patient.id,
            sourceDomain: chgDept,
            items: [{ description: chgDesc.trim(), quantity: qtyNum, unitPrice: unitNum }]
          };

      const res = await secureFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setCallFeedback(`${DEPT_LABELS[chgDept] || chgDept} charge posted to running bill (Cashier collection pending).`);
        setChgDesc('');
        setChgQty('1');
        setChgPrice('');
        setShowChargeForm(false);
        await loadLedger(ledger.patient.id);
        await loadQueue();
      } else {
        setCallFeedback(json?.error?.message || `Failed to post charge (HTTP ${res.status}).`);
      }
    } catch {
      setCallFeedback('Network error posting department charge.');
    } finally {
      setSavingCharge(false);
    }
  };

  const openWhatsAppEstimate = () => {
    if (!ledger) return;
    const lines = [
      `Namaste ${contactName || ledger.patient.fullName},`,
      `Pending Hospital Bill Update (${ledger.patient.mrn || ledger.patient.fullName}):`,
      ...ledger.departmentSummary.map((d) => `• ${DEPT_LABELS[d.department] || d.department}: ${formatInr(d.totalAmount)}`),
      `Total Bill: ${formatInr(ledger.totals.grandTotal)}`,
      `Paid (Cashier): ${formatInr(ledger.totals.totalPaid)}`,
      `Balance Due: ${formatInr(ledger.totals.balanceDue)}`,
      `Please pay at the Hospital Central Cashier Counter and collect your official receipt.`
    ];
    const phoneDigits = contactPhone.replace(/\D/g, '');
    const waBase = phoneDigits.length >= 10
      ? `https://wa.me/${phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits}`
      : 'https://api.whatsapp.com/send';
    window.open(`${waBase}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
    setCallStatus('WHATSAPP_SENT');
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: selectedPatientId ? 'minmax(320px, 1fr) minmax(420px, 1.45fr)' : '1fr', gap: '16px' }}>
      {/* Left: Pending Dues Queue */}
      <div style={{ backgroundColor: 'var(--ds-color-surface)', border: '1px solid var(--ds-color-border)', borderRadius: '12px', padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
              Admin Pending Dues &amp; Guardian Call Desk
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--ds-color-text-muted)' }}>
              Departments post charges only • Admin reviews &amp; calls guardian • Only Cashier collects payment
            </p>
          </div>
          <button
            type="button"
            onClick={loadQueue}
            style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--ds-color-border)', backgroundColor: 'transparent', color: 'var(--ds-color-text-primary)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600 }}
          >
            ↻ Refresh
          </button>
        </div>

        {loading && <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ds-color-text-muted)' }}>Loading live patient dues from PostgreSQL...</div>}
        {!loading && error && (
          <div style={{ padding: '12px', borderRadius: '8px', backgroundColor: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#FCA5A5', fontSize: '0.84rem' }}>
            {error}
          </div>
        )}
        {!loading && !error && dues.length === 0 && (
          <div style={{ padding: '28px', textAlign: 'center', color: 'var(--ds-color-text-muted)', fontSize: '0.88rem' }}>
            No pending department charges or unpaid invoices found in this hospital tenant.
          </div>
        )}

        {!loading && dues.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {dues.map((row) => {
              const isSelected = selectedPatientId === row.patientId;
              return (
                <div
                  key={row.patientId}
                  onClick={() => loadLedger(row.patientId)}
                  style={{
                    padding: '12px',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    border: isSelected ? '1.5px solid #38BDF8' : '1px solid var(--ds-color-border)',
                    backgroundColor: isSelected ? 'rgba(56,189,248,0.08)' : 'rgba(255,255,255,0.02)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <div>
                      <strong style={{ color: 'var(--ds-color-text-primary)', fontSize: '0.92rem' }}>{row.patientName}</strong>
                      <div style={{ fontSize: '0.74rem', color: 'var(--ds-color-text-muted)' }}>
                        {row.mrn ? `UHID: ${row.mrn}` : 'No MRN'}
                        {row.guardianPhone ? ` • Guardian: ${row.guardianPhone}` : ' • No guardian phone'}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#F59E0B' }}>{formatInr(row.balanceDue)}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--ds-color-text-muted)' }}>
                        Unbilled: {formatInr(row.unbilledTotal)}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                    {Object.entries(row.departmentTotals).map(([dept, amt]) => (
                      <span
                        key={dept}
                        style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: 'rgba(14,165,233,0.14)', color: '#7DD3FC' }}
                      >
                        {DEPT_LABELS[dept] || dept}: {formatInr(amt)}
                      </span>
                    ))}
                    {row.pricePending && (
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', backgroundColor: 'rgba(234,179,8,0.18)', color: '#FDE047' }}>
                        Tariff Pending
                      </span>
                    )}
                  </div>
                  {row.lastCall && (
                    <div style={{ marginTop: '6px', fontSize: '0.71rem', color: '#34D399' }}>
                      Last Call: {row.lastCall.callStatus} — {row.lastCall.notes}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Itemized Ledger + Guardian Call Log */}
      {selectedPatientId && (
        <div style={{ backgroundColor: 'var(--ds-color-surface)', border: '1px solid var(--ds-color-border)', borderRadius: '12px', padding: '16px' }}>
          {ledgerLoading && <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ds-color-text-muted)' }}>Loading itemized patient bill...</div>}
          {!ledgerLoading && ledger && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--ds-color-text-primary)' }}>{ledger.patient.fullName}</h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--ds-color-text-muted)' }}>UHID: {ledger.patient.mrn || '—'}</div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setShowChargeForm((v) => !v)}
                    style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #38BDF8', backgroundColor: 'rgba(56,189,248,0.12)', color: '#7DD3FC', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    + Post Dept Charge
                  </button>
                  {onGoToCashier && (
                    <button
                      type="button"
                      onClick={onGoToCashier}
                      style={{ padding: '6px 10px', borderRadius: '6px', border: 'none', backgroundColor: '#10B981', color: '#052E16', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                    >
                      Send to Cashier ➔
                    </button>
                  )}
                </div>
              </div>

              {/* Totals Strip */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(255,255,255,0.04)' }}>
                  <div style={{ fontSize: '0.68rem', color: 'var(--ds-color-text-muted)' }}>Total Bill</div>
                  <div style={{ fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>{formatInr(ledger.totals.grandTotal)}</div>
                </div>
                <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(14,165,233,0.1)' }}>
                  <div style={{ fontSize: '0.68rem', color: '#7DD3FC' }}>Unbilled Dept</div>
                  <div style={{ fontWeight: 800, color: '#38BDF8' }}>{formatInr(ledger.totals.unbilledTotal)}</div>
                </div>
                <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(16,185,129,0.1)' }}>
                  <div style={{ fontSize: '0.68rem', color: '#6EE7B7' }}>Paid (Cashier)</div>
                  <div style={{ fontWeight: 800, color: '#10B981' }}>{formatInr(ledger.totals.totalPaid)}</div>
                </div>
                <div style={{ padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(245,158,11,0.12)' }}>
                  <div style={{ fontSize: '0.68rem', color: '#FCD34D' }}>Balance Due</div>
                  <div style={{ fontWeight: 800, color: '#F59E0B' }}>{formatInr(ledger.totals.balanceDue)}</div>
                </div>
              </div>

              {showChargeForm && (
                <form onSubmit={handlePostDeptCharge} style={{ padding: '12px', borderRadius: '8px', border: '1px dashed rgba(56,189,248,0.4)', display: 'grid', gridTemplateColumns: '1fr 2fr 0.7fr 1fr auto', gap: '8px', alignItems: 'end' }}>
                  <label style={{ fontSize: '0.72rem', color: 'var(--ds-color-text-muted)' }}>
                    Dept
                    <select value={chgDept} onChange={(e) => setChgDept(e.target.value)} style={{ width: '100%', padding: '6px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)' }}>
                      {['ICU', 'PHARMACY', 'LAB', 'RADIOLOGY', 'OT', 'BLOOD_BANK', 'EMERGENCY', 'DIETARY', 'BED_CHARGES', 'NURSING'].map((d) => (
                        <option key={d} value={d}>{DEPT_LABELS[d] || d}</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: '0.72rem', color: 'var(--ds-color-text-muted)' }}>
                    Service / Item
                    <input value={chgDesc} onChange={(e) => setChgDesc(e.target.value)} placeholder="e.g. Ventilator Day Charge" required style={{ width: '100%', padding: '6px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)' }} />
                  </label>
                  <label style={{ fontSize: '0.72rem', color: 'var(--ds-color-text-muted)' }}>
                    Qty
                    <input type="number" min="1" value={chgQty} onChange={(e) => setChgQty(e.target.value)} style={{ width: '100%', padding: '6px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)' }} />
                  </label>
                  <label style={{ fontSize: '0.72rem', color: 'var(--ds-color-text-muted)' }}>
                    Rate (₹)
                    <input type="number" min="0" step="0.01" value={chgPrice} onChange={(e) => setChgPrice(e.target.value)} placeholder="Rate" style={{ width: '100%', padding: '6px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)' }} />
                  </label>
                  <button type="submit" disabled={savingCharge} style={{ padding: '7px 12px', borderRadius: '6px', border: 'none', background: '#0284C7', color: '#FFF', fontWeight: 700, cursor: 'pointer' }}>
                    {savingCharge ? '...' : 'Post'}
                  </button>
                </form>
              )}

              {/* Department-wise Summary ("Kis chij ki kya bill hai") */}
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: '0.84rem', color: 'var(--ds-color-text-primary)' }}>Department-Wise Breakdown</h4>
                {ledger.departmentSummary.length === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--ds-color-text-muted)' }}>No charges recorded yet.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px' }}>
                    {ledger.departmentSummary.map((d) => (
                      <div key={d.department} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }}>
                        <div style={{ fontWeight: 700, color: '#7DD3FC' }}>{DEPT_LABELS[d.department] || d.department}</div>
                        <div style={{ fontWeight: 800, color: 'var(--ds-color-text-primary)', marginTop: '2px' }}>{formatInr(d.totalAmount)}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--ds-color-text-muted)' }}>
                          {d.itemCount} item(s) • Unbilled {formatInr(d.unbilledAmount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Unbilled Department Entries */}
              {ledger.unbilledCharges.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 6px', fontSize: '0.84rem', color: 'var(--ds-color-text-primary)' }}>Unbilled Department Entries (Awaiting Cashier)</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {ledger.unbilledCharges.map((ch) => (
                      <div key={ch.chargeId} style={{ padding: '8px 10px', borderRadius: '8px', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--ds-color-border)', fontSize: '0.76rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                          <span>[{DEPT_LABELS[ch.department] || ch.department}] {ch.chargeNumber}</span>
                          <span>{ch.pricePending ? 'Tariff Pending' : formatInr(ch.grandTotal)}</span>
                        </div>
                        {ch.items.map((it) => (
                          <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--ds-color-text-muted)', marginTop: '2px' }}>
                            <span>• {it.description} (×{it.quantity})</span>
                            <span>{it.pricePending ? 'Pending Rate' : formatInr(it.netAmount)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Guardian Call Action Form */}
              <form onSubmit={handleLogCall} style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.28)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <strong style={{ fontSize: '0.86rem', color: '#34D399' }}>Call Guardian &amp; Record Payment Follow-Up</strong>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    {contactPhone && (
                      <a href={`tel:${contactPhone}`} style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: '#0284C7', color: '#FFF', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                        📞 Call Now
                      </a>
                    )}
                    <button type="button" onClick={openWhatsAppEstimate} style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', backgroundColor: '#25D366', color: '#052E16', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                      💬 Share Bill Summary
                    </button>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                  <input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Guardian name" required style={{ padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }} />
                  <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="Guardian phone" required style={{ padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }} />
                  <select value={callStatus} onChange={(e) => setCallStatus(e.target.value as any)} style={{ padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }}>
                    <option value="CALLED_INFORMED">Called &amp; Informed</option>
                    <option value="PROMISED_TO_PAY">Promised to Pay</option>
                    <option value="CALLBACK_REQUESTED">Callback Requested</option>
                    <option value="NO_ANSWER">No Answer</option>
                    <option value="WHATSAPP_SENT">WhatsApp Estimate Sent</option>
                  </select>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr auto', gap: '8px' }}>
                  <input type="number" min="0" step="0.01" value={promisedAmount} onChange={(e) => setPromisedAmount(e.target.value)} placeholder="Promised ₹ (opt)" style={{ padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }} />
                  <input value={callNotes} onChange={(e) => setCallNotes(e.target.value)} placeholder="Call summary / guardian response" style={{ padding: '7px', borderRadius: '6px', background: '#0F172A', color: '#F8FAFC', border: '1px solid var(--ds-color-border)', fontSize: '0.78rem' }} />
                  <button type="submit" disabled={savingCall} style={{ padding: '7px 14px', borderRadius: '6px', border: 'none', backgroundColor: '#10B981', color: '#052E16', fontWeight: 800, cursor: 'pointer', fontSize: '0.78rem' }}>
                    {savingCall ? 'Saving...' : 'Log Call'}
                  </button>
                </div>
                {callFeedback && <div style={{ fontSize: '0.76rem', color: '#FDE047' }}>{callFeedback}</div>}
              </form>

              {/* Recent Guardian Call Logs */}
              {ledger.guardianCallLogs.length > 0 && (
                <div>
                  <h4 style={{ margin: '0 0 6px', fontSize: '0.8rem', color: 'var(--ds-color-text-muted)' }}>Call &amp; Reminder History</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {ledger.guardianCallLogs.slice(0, 6).map((log) => (
                      <div key={log.id} style={{ fontSize: '0.74rem', color: 'var(--ds-color-text-secondary)', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                        <span><strong>{log.callStatus}</strong> — {log.contactName} ({log.contactPhone}): {log.notes}</span>
                        <span style={{ color: 'var(--ds-color-text-muted)', whiteSpace: 'nowrap' }}>{new Date(log.timestamp).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
