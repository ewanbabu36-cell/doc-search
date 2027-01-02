import React, { useEffect, useState, useCallback } from 'react';
import { type Language } from '../i18n.js';
import { patientApiService, type PatientProfile } from '../services/patient-api.js';

interface Props {
  language: Language;
  patient: PatientProfile;
  onClose: () => void;
}

const DEPT_LABEL: Record<string, { en: string; hi: string }> = {
  ICU: { en: 'ICU / Ventilator', hi: 'आईसीयू / वेंटिलेटर' },
  PHARMACY: { en: 'Pharmacy / Medicines', hi: 'दवाइयां / फार्मेसी' },
  LAB: { en: 'Pathology / Lab Tests', hi: 'पैथोलॉजी / लैब जांच' },
  RADIOLOGY: { en: 'Radiology / Imaging', hi: 'रेडियोलॉजी / स्कैन' },
  OT: { en: 'Operation Theatre (OT)', hi: 'ऑपरेशन थिएटर (OT)' },
  BLOOD_BANK: { en: 'Blood Bank', hi: 'ब्लड बैंक' },
  EMERGENCY: { en: 'Emergency Care', hi: 'इमरजेंसी सेवा' },
  DIETARY: { en: 'Dietary / Meals', hi: 'डाइट / भोजन' },
  BED_CHARGES: { en: 'Ward / Bed Charges', hi: 'वार्ड / बेड चार्ज' },
  NURSING: { en: 'Nursing Care', hi: 'नर्सिंग सेवा' },
  CONSULTATION: { en: 'Doctor Consultation', hi: 'डॉक्टर परामर्श' },
  IPD: { en: 'Inpatient (IPD)', hi: 'इनपेशेंट (IPD)' },
  GENERAL: { en: 'General Services', hi: 'सामान्य सेवा' }
};

const formatInr = (val: number) => `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const DigitalReceiptModal: React.FC<Props> = ({ language, patient, onClose }) => {
  const isHi = language === 'hi';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ledger, setLedger] = useState<Awaited<ReturnType<typeof patientApiService.getPatientBillingLedger>>['data']>(null);
  const [expandedDept, setExpandedDept] = useState<string | null>(null);

  const loadBill = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await patientApiService.getPatientBillingLedger(patient.id, patient.phone);
    setLoading(false);
    if (!res.success || !res.data) {
      setError(res.error || (isHi ? 'बिल जानकारी लोड नहीं हो सकी।' : 'Could not load billing ledger.'));
      setLedger(null);
      return;
    }
    setLedger(res.data);
  }, [patient.id, patient.phone, isHi]);

  useEffect(() => {
    loadBill();
  }, [loadBill]);

  const deptLabel = (dept: string) => {
    const entry = DEPT_LABEL[dept];
    if (!entry) return dept;
    return isHi ? entry.hi : entry.en;
  };

  const shareOnWhatsApp = () => {
    if (!ledger) return;
    const lines = [
      `Hospital Bill Summary — ${patient.fullName} (UHID: ${patient.uhid})`,
      ...ledger.departmentSummary.map((d) => `• ${deptLabel(d.department)}: ${formatInr(d.totalAmount)}`),
      `Total Bill: ${formatInr(ledger.totals.grandTotal)}`,
      `Paid (Cashier): ${formatInr(ledger.totals.totalPaid)}`,
      `Balance Due: ${formatInr(ledger.totals.balanceDue)}`
    ];
    if (typeof window !== 'undefined') {
      window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
    }
  };

  const hasAnyActivity =
    ledger &&
    (ledger.departmentSummary.length > 0 || ledger.unbilledCharges.length > 0 || ledger.invoices.length > 0 || ledger.payments.length > 0);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.86)',
        backdropFilter: 'blur(8px)',
        zIndex: 210,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: '#FFFFFF',
          color: '#0F172A',
          borderRadius: '20px',
          padding: '20px',
          boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5)',
          fontFamily: 'Inter, system-ui, sans-serif'
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div>
            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>
              🧾 {isHi ? 'मेरा लाइव अस्पताल बिल व रसीदें' : 'My Live Hospital Bill & Receipts'}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748B' }}>
              {patient.fullName} • UHID: {patient.uhid}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onClick={loadBill}
              title="Refresh live bill"
              style={{ backgroundColor: '#F1F5F9', border: 'none', color: '#0F172A', width: '32px', height: '32px', borderRadius: '50%', cursor: 'pointer', fontWeight: 700 }}
            >
              ↻
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{ backgroundColor: '#F1F5F9', border: 'none', color: '#64748B', width: '32px', height: '32px', borderRadius: '50%', fontSize: '1rem', cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>
        </div>

        {loading && (
          <div style={{ padding: '32px 12px', textAlign: 'center', color: '#64748B', fontSize: '0.875rem' }}>
            {isHi ? 'अस्पताल से आपका लाइव बिल लोड हो रहा है...' : 'Loading live itemized bill from hospital...'}
          </div>
        )}

        {!loading && error && (
          <div style={{ padding: '14px', borderRadius: '12px', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '0.82rem' }}>
            {error}
          </div>
        )}

        {!loading && !error && !hasAnyActivity && (
          <div style={{ padding: '28px 16px', textAlign: 'center', backgroundColor: '#F8FAFC', borderRadius: '14px', border: '1px solid #E2E8F0' }}>
            <div style={{ fontSize: '1.75rem', marginBottom: '6px' }}>✅</div>
            <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0F172A' }}>
              {isHi ? 'अभी कोई बिल या बकाया नहीं है' : 'No bills or pending charges yet'}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '4px' }}>
              {isHi
                ? 'ICU, फार्मेसी, लैब या वार्ड से जब भी चार्ज दर्ज होगा, पूरा विवरण यहाँ दिखेगा।'
                : 'Whenever ICU, Pharmacy, Lab, OT, or Ward posts a charge, the full breakdown will appear here.'}
            </div>
          </div>
        )}

        {!loading && !error && ledger && hasAnyActivity && (
          <>
            {/* Summary Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
              <div style={{ backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 700 }}>{isHi ? 'कुल बिल' : 'Total Bill'}</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0F172A' }}>{formatInr(ledger.totals.grandTotal)}</div>
              </div>
              <div style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.7rem', color: '#047857', fontWeight: 700 }}>{isHi ? 'कैशियर को भुगतान' : 'Paid (Cashier)'}</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#065F46' }}>{formatInr(ledger.totals.totalPaid)}</div>
              </div>
              <div style={{ backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.7rem', color: '#1D4ED8', fontWeight: 700 }}>{isHi ? 'विभागीय एंट्री (Unbilled)' : 'Unbilled Dept Entries'}</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#1E3A8A' }}>{formatInr(ledger.totals.unbilledTotal)}</div>
              </div>
              <div style={{ backgroundColor: ledger.totals.balanceDue > 0 ? '#FFFBEB' : '#ECFDF5', border: `1px solid ${ledger.totals.balanceDue > 0 ? '#FDE68A' : '#A7F3D0'}`, borderRadius: '12px', padding: '10px' }}>
                <div style={{ fontSize: '0.7rem', color: ledger.totals.balanceDue > 0 ? '#B45309' : '#047857', fontWeight: 700 }}>{isHi ? 'बकाया राशि' : 'Balance Due'}</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 900, color: ledger.totals.balanceDue > 0 ? '#92400E' : '#065F46' }}>{formatInr(ledger.totals.balanceDue)}</div>
              </div>
            </div>

            {ledger.totals.balanceDue > 0 && (
              <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '10px', backgroundColor: '#FFFBEB', border: '1px solid #FCD34D', fontSize: '0.76rem', color: '#92400E', fontWeight: 600 }}>
                {isHi
                  ? 'कृपया भुगतान केवल अस्पताल के मुख्य कैशियर काउंटर पर करें और पक्की रसीद प्राप्त करें।'
                  : 'Please pay at the Hospital Central Cashier Counter only and collect your official receipt.'}
              </div>
            )}

            {/* Department-Wise Itemized Breakdown ("Kis chij ki kya bill hai") */}
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', marginBottom: '8px' }}>
                {isHi ? 'किस चीज़ का कितना बिल है (विभाग अनुसार)' : 'Itemized Breakdown by Department'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {ledger.departmentSummary.map((dept) => {
                  const isOpen = expandedDept === dept.department;
                  const deptUnbilled = ledger.unbilledCharges.filter((c) => c.department === dept.department);
                  const deptInvItems = ledger.invoices
                    .filter((i) => i.status !== 'VOIDED' && i.status !== 'CANCELLED')
                    .flatMap((i) => i.items.filter((it) => it.department === dept.department).map((it) => ({ ...it, invoiceNumber: i.invoiceNumber, invStatus: i.status, issuedAt: i.issuedAt })));

                  return (
                    <div key={dept.department} style={{ border: '1px solid #E2E8F0', borderRadius: '10px', overflow: 'hidden' }}>
                      <button
                        type="button"
                        onClick={() => setExpandedDept(isOpen ? null : dept.department)}
                        style={{
                          width: '100%',
                          padding: '10px 12px',
                          backgroundColor: '#F8FAFC',
                          border: 'none',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A' }}>{deptLabel(dept.department)}</div>
                          <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                            {dept.itemCount} item(s){dept.unbilledAmount > 0 ? ` • Unbilled: ${formatInr(dept.unbilledAmount)}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <strong style={{ fontSize: '0.88rem', color: '#0F172A' }}>{formatInr(dept.totalAmount)}</strong>
                          <span style={{ fontSize: '0.72rem', color: '#64748B' }}>{isOpen ? '▲' : '▼'}</span>
                        </div>
                      </button>

                      {isOpen && (
                        <div style={{ padding: '8px 12px', backgroundColor: '#FFFFFF', borderTop: '1px solid #E2E8F0', fontSize: '0.74rem' }}>
                          {deptUnbilled.flatMap((c) => c.items.map((it) => (
                            <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '4px 0', borderBottom: '1px dashed #E2E8F0' }}>
                              <div>
                                <div style={{ fontWeight: 600, color: '#0F172A' }}>{it.description}</div>
                                <div style={{ fontSize: '0.66rem', color: '#2563EB' }}>
                                  Qty {it.quantity} × {formatInr(it.unitPrice)} • {isHi ? 'कैशियर बिल पेंडिंग' : 'Pending Cashier Bill'}
                                </div>
                              </div>
                              <strong>{it.pricePending ? 'Pending' : formatInr(it.netAmount)}</strong>
                            </div>
                          )))}
                          {deptInvItems.map((it) => (
                            <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '4px 0', borderBottom: '1px dashed #E2E8F0' }}>
                              <div>
                                <div style={{ fontWeight: 600, color: '#0F172A' }}>{it.description}</div>
                                <div style={{ fontSize: '0.66rem', color: '#64748B' }}>
                                  Qty {it.quantity} × {formatInr(it.unitPrice)} • {it.invoiceNumber} ({it.invStatus})
                                </div>
                              </div>
                              <strong>{formatInr(it.netAmount)}</strong>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Verified Cashier Receipts */}
            {ledger.payments.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#065F46', marginBottom: '6px' }}>
                  {isHi ? 'कैशियर भुगतान रसीदें' : 'Verified Cashier Payment Receipts'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {ledger.payments.map((p) => (
                    <div key={p.id} style={{ padding: '8px 10px', borderRadius: '10px', backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0', fontSize: '0.75rem', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 800, color: '#065F46' }}>{p.receiptNumber || p.paymentNumber}</div>
                        <div style={{ fontSize: '0.67rem', color: '#047857' }}>
                          {p.paymentMethod} • {new Date(p.receivedAt).toLocaleString('en-IN')}
                        </div>
                      </div>
                      <strong style={{ color: '#065F46' }}>{formatInr(p.amount)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Admin Payment Reminder History */}
            {ledger.guardianCallLogs.length > 0 && (
              <div style={{ marginBottom: '14px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#475569', marginBottom: '4px' }}>
                  {isHi ? 'अस्पताल भुगतान अपडेट' : 'Hospital Payment Notifications'}
                </div>
                {ledger.guardianCallLogs.slice(0, 3).map((g) => (
                  <div key={g.id} style={{ fontSize: '0.72rem', color: '#64748B', padding: '4px 0', borderBottom: '1px dashed #E2E8F0' }}>
                    {new Date(g.timestamp).toLocaleDateString('en-IN')} • {g.callStatus}: {g.notes}
                  </div>
                ))}
              </div>
            )}

            {/* Actions */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                onClick={() => window.print()}
                style={{ backgroundColor: '#0F172A', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '12px', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer' }}
              >
                🖨️ {isHi ? 'प्रिंट / सेव' : 'Print / Save'}
              </button>
              <button
                type="button"
                onClick={shareOnWhatsApp}
                style={{ backgroundColor: '#25D366', color: '#FFFFFF', border: 'none', borderRadius: '12px', padding: '12px', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer' }}
              >
                💬 WhatsApp
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
