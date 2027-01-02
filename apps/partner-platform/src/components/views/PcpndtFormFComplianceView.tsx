import React, { useState, useEffect, useCallback } from 'react';
import { apiRequest, getAuthToken } from '../../services/api-client.js';

interface PcpndtFormFRecord {
  id: string;
  formSerialNumber: string;
  reportMonth: string;
  facilityPcpndtRegNumber: string;
  patientName: string;
  patientAge: number;
  husbandOrFatherName: string;
  patientAddress: string;
  patientPhone?: string | null;
  childrenLivingMale: number;
  childrenLivingFemale: number;
  lmpDate?: string | null;
  gestationWeeks?: number | null;
  referringDoctorName: string;
  referringDoctorRegNo: string;
  sonologistName: string;
  sonologistRegNo: string;
  procedureIndications: string[];
  procedureType: string;
  procedureDate: string;
  resultSummary: string;
  mtpAdvised: boolean;
  patientDeclarationSigned: boolean;
  doctorDeclarationSigned: boolean;
  sexDeterminationProhibitedAck: boolean;
  status: string;
  createdAt: string;
}

interface PacsStatusSnapshot {
  configured: boolean;
  reachable: boolean;
  errorCode?: string;
  message?: string;
  orthancVersion?: string;
}

const API_BASE_URL = ((import.meta as any)?.env?.VITE_API_URL as string) || '';

async function openAuthenticatedPdf(path: string, filename: string): Promise<void> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    credentials: 'include',
    headers
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`PDF download failed (${res.status}): ${errText}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const PcpndtFormFComplianceView: React.FC = () => {
  const [month, setMonth] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [records, setRecords] = useState<PcpndtFormFRecord[]>([]);
  const [pacsStatus, setPacsStatus] = useState<PacsStatusSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);

  const [form, setForm] = useState({
    facilityPcpndtRegNumber: '',
    patientName: '',
    patientAge: '28',
    husbandOrFatherName: '',
    patientAddress: '',
    patientPhone: '',
    childrenLivingMale: '0',
    childrenLivingFemale: '0',
    lmpDate: '',
    gestationWeeks: '',
    referringDoctorName: '',
    referringDoctorRegNo: '',
    sonologistName: '',
    sonologistRegNo: '',
    procedureIndicationsText: 'Routine obstetric growth & anomaly evaluation',
    procedureType: 'ULTRASONOGRAPHY',
    procedureDate: new Date().toISOString().slice(0, 10),
    resultSummary: '',
    mtpAdvised: false,
    patientDeclarationSigned: false,
    doctorDeclarationSigned: false,
    sexDeterminationProhibitedAck: false,
    finalize: true
  });

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recRes, pacsRes] = await Promise.all([
        apiRequest<PcpndtFormFRecord[]>(`/api/v1/partner/radiology/pcpndt/form-f?month=${encodeURIComponent(month)}`),
        apiRequest<PacsStatusSnapshot>('/api/v1/partner/radiology/pacs/status')
      ]);
      if (recRes.success && Array.isArray(recRes.data)) {
        setRecords(recRes.data);
      } else {
        setError(recRes.error?.message || 'Unable to load PC-PNDT Form F records.');
      }
      if (pacsRes.success && pacsRes.data) {
        setPacsStatus(pacsRes.data);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load PC-PNDT compliance records.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const indications = form.procedureIndicationsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (indications.length === 0) {
      setError('At least one clinical indication is required for PC-PNDT Form F.');
      return;
    }
    if (
      form.finalize &&
      (!form.patientDeclarationSigned || !form.doctorDeclarationSigned || !form.sexDeterminationProhibitedAck)
    ) {
      setError('All 3 statutory declarations must be confirmed before finalizing Form F.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        facilityPcpndtRegNumber: form.facilityPcpndtRegNumber.trim(),
        patientName: form.patientName.trim(),
        patientAge: Number(form.patientAge),
        husbandOrFatherName: form.husbandOrFatherName.trim(),
        patientAddress: form.patientAddress.trim(),
        patientPhone: form.patientPhone.trim() || null,
        childrenLivingMale: Number(form.childrenLivingMale) || 0,
        childrenLivingFemale: Number(form.childrenLivingFemale) || 0,
        lmpDate: form.lmpDate.trim() || null,
        gestationWeeks: form.gestationWeeks.trim() ? Number(form.gestationWeeks) : null,
        referringDoctorName: form.referringDoctorName.trim(),
        referringDoctorRegNo: form.referringDoctorRegNo.trim(),
        sonologistName: form.sonologistName.trim(),
        sonologistRegNo: form.sonologistRegNo.trim(),
        procedureIndications: indications,
        procedureType: form.procedureType.trim() || 'ULTRASONOGRAPHY',
        procedureDate: form.procedureDate,
        resultSummary: form.resultSummary.trim(),
        mtpAdvised: form.mtpAdvised,
        patientDeclarationSigned: form.patientDeclarationSigned,
        doctorDeclarationSigned: form.doctorDeclarationSigned,
        sexDeterminationProhibitedAck: form.sexDeterminationProhibitedAck,
        finalize: form.finalize
      };

      const res = await apiRequest<PcpndtFormFRecord>('/api/v1/partner/radiology/pcpndt/form-f', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      if (!res.success) {
        setError(res.error?.message || 'Failed to save PC-PNDT Form F record.');
        return;
      }
      setNotice(`Saved Form F ${res.data?.formSerialNumber || ''} (${res.data?.status || 'SAVED'}).`);
      setShowCreateForm(false);
      await loadRecords();
    } catch (err: any) {
      setError(err?.message || 'Network error while saving Form F.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadMonthlyPdf = async () => {
    setError(null);
    try {
      await openAuthenticatedPdf(
        `/api/v1/partner/radiology/pcpndt/monthly-register/pdf?month=${encodeURIComponent(month)}`,
        `PCPNDT-Monthly-Register-${month}.pdf`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to generate monthly PC-PNDT PDF.');
    }
  };

  const handleDownloadSinglePdf = async (rec: PcpndtFormFRecord) => {
    setError(null);
    try {
      await openAuthenticatedPdf(
        `/api/v1/partner/radiology/pcpndt/form-f/${encodeURIComponent(rec.id)}/pdf`,
        `PCPNDT-${rec.formSerialNumber}.pdf`
      );
    } catch (err: any) {
      setError(err?.message || 'Unable to generate Form F PDF.');
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #334155',
    backgroundColor: '#0F172A',
    color: '#F8FAFC',
    fontSize: '0.82rem',
    boxSizing: 'border-box'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', color: '#F8FAFC' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(15, 23, 42, 0.85)', border: '1px solid #334155' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
            PC-PNDT Act Form F Register & Monthly Authority PDF
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#94A3B8' }}>
            PostgreSQL 18 RLS-backed obstetric ultrasound statutory records (submission due by 5th of following month).
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="month"
            aria-label="Report month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            style={{ ...inputStyle, width: '160px' }}
          />
          <button
            type="button"
            onClick={handleDownloadMonthlyPdf}
            style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #38BDF8', backgroundColor: '#0369A1', color: '#FFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
          >
            Export Monthly PDF
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #10B981', backgroundColor: '#047857', color: '#FFF', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
          >
            {showCreateForm ? 'Close Form' : '+ New Form F'}
          </button>
        </div>
      </div>

      {/* Live Orthanc PACS Status Banner (Honest Fail-Closed Status) */}
      {pacsStatus && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', fontSize: '0.78rem', border: `1px solid ${pacsStatus.reachable ? '#10B981' : '#F59E0B'}`, backgroundColor: pacsStatus.reachable ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)', color: pacsStatus.reachable ? '#6EE7B7' : '#FDE68A' }}>
          <strong>Orthanc DICOMweb PACS:</strong>{' '}
          {pacsStatus.reachable
            ? `Connected${pacsStatus.orthancVersion ? ` (v${pacsStatus.orthancVersion})` : ''}`
            : pacsStatus.configured
              ? `Configured but unreachable (${pacsStatus.message || pacsStatus.errorCode || 'OFFLINE'})`
              : 'Not configured (ORTHANC_BASE_URL unset — fail-closed 503 PACS_NOT_CONFIGURED; zero mock DICOM fallback).'}
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid #EF4444', backgroundColor: 'rgba(239,68,68,0.15)', color: '#FCA5A5', fontSize: '0.82rem' }}>
          {error}
        </div>
      )}
      {notice && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid #10B981', backgroundColor: 'rgba(16,185,129,0.15)', color: '#6EE7B7', fontSize: '0.82rem' }}>
          {notice}
        </div>
      )}

      {showCreateForm && (
        <form onSubmit={handleSubmit} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', padding: '16px', borderRadius: '12px', backgroundColor: '#1E293B', border: '1px solid #475569' }}>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Facility PC-PNDT Reg No *
            <input required value={form.facilityPcpndtRegNumber} onChange={(e) => setForm({ ...form, facilityPcpndtRegNumber: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Procedure Date *
            <input type="date" required value={form.procedureDate} onChange={(e) => setForm({ ...form, procedureDate: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Patient Name *
            <input required value={form.patientName} onChange={(e) => setForm({ ...form, patientName: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Patient Age (12–70) *
            <input type="number" min={12} max={70} required value={form.patientAge} onChange={(e) => setForm({ ...form, patientAge: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Husband / Father Name *
            <input required value={form.husbandOrFatherName} onChange={(e) => setForm({ ...form, husbandOrFatherName: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Patient Phone
            <input value={form.patientPhone} onChange={(e) => setForm({ ...form, patientPhone: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1', gridColumn: 'span 2' }}>
            Full Address *
            <input required value={form.patientAddress} onChange={(e) => setForm({ ...form, patientAddress: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Living Sons
            <input type="number" min={0} max={20} value={form.childrenLivingMale} onChange={(e) => setForm({ ...form, childrenLivingMale: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Living Daughters
            <input type="number" min={0} max={20} value={form.childrenLivingFemale} onChange={(e) => setForm({ ...form, childrenLivingFemale: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            LMP Date
            <input type="date" value={form.lmpDate} onChange={(e) => setForm({ ...form, lmpDate: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Gestation Weeks
            <input type="number" min={1} max={45} value={form.gestationWeeks} onChange={(e) => setForm({ ...form, gestationWeeks: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Referring Doctor Name *
            <input required value={form.referringDoctorName} onChange={(e) => setForm({ ...form, referringDoctorName: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Referring Doctor Reg No *
            <input required value={form.referringDoctorRegNo} onChange={(e) => setForm({ ...form, referringDoctorRegNo: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Sonologist / Radiologist Name *
            <input required value={form.sonologistName} onChange={(e) => setForm({ ...form, sonologistName: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1' }}>
            Sonologist Reg No *
            <input required value={form.sonologistRegNo} onChange={(e) => setForm({ ...form, sonologistRegNo: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1', gridColumn: '1 / -1' }}>
            Indications (comma-separated) *
            <input required value={form.procedureIndicationsText} onChange={(e) => setForm({ ...form, procedureIndicationsText: e.target.value })} style={inputStyle} />
          </label>
          <label style={{ fontSize: '0.75rem', color: '#CBD5E1', gridColumn: '1 / -1' }}>
            Findings / Result Summary *
            <textarea required rows={2} value={form.resultSummary} onChange={(e) => setForm({ ...form, resultSummary: e.target.value })} style={inputStyle} />
          </label>

          <div style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px', borderRadius: '8px', backgroundColor: '#0F172A', border: '1px solid #334155', fontSize: '0.78rem' }}>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="checkbox" checked={form.patientDeclarationSigned} onChange={(e) => setForm({ ...form, patientDeclarationSigned: e.target.checked })} />
              Patient Declaration signed (will not seek fetal sex disclosure)
            </label>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="checkbox" checked={form.doctorDeclarationSigned} onChange={(e) => setForm({ ...form, doctorDeclarationSigned: e.target.checked })} />
              Doctor / Sonologist Declaration signed
            </label>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="checkbox" checked={form.sexDeterminationProhibitedAck} onChange={(e) => setForm({ ...form, sexDeterminationProhibitedAck: e.target.checked })} />
              Mandatory acknowledgement: Sex selection / determination is strictly prohibited under PC-PNDT Act
            </label>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input type="checkbox" checked={form.mtpAdvised} onChange={(e) => setForm({ ...form, mtpAdvised: e.target.checked })} />
              MTP Advised (clinical indication documented)
            </label>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontWeight: 700, color: '#38BDF8' }}>
              <input type="checkbox" checked={form.finalize} onChange={(e) => setForm({ ...form, finalize: e.target.checked })} />
              Finalize immediately (requires all 3 declarations above)
            </label>
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="submit" disabled={submitting} style={{ padding: '9px 16px', borderRadius: '6px', border: 'none', backgroundColor: '#0284C7', color: '#FFF', fontWeight: 700, cursor: submitting ? 'not-allowed' : 'pointer' }}>
              {submitting ? 'Saving...' : 'Save PC-PNDT Form F'}
            </button>
          </div>
        </form>
      )}

      {/* Records Table */}
      <div style={{ borderRadius: '12px', border: '1px solid #334155', backgroundColor: '#0F172A', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
          <thead>
            <tr style={{ backgroundColor: '#1E293B', color: '#94A3B8', textAlign: 'left' }}>
              <th style={{ padding: '10px 12px' }}>Serial</th>
              <th style={{ padding: '10px 12px' }}>Date</th>
              <th style={{ padding: '10px 12px' }}>Patient</th>
              <th style={{ padding: '10px 12px' }}>Sonologist</th>
              <th style={{ padding: '10px 12px' }}>Status</th>
              <th style={{ padding: '10px 12px' }}>PDF</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={6} style={{ padding: '18px', textAlign: 'center', color: '#94A3B8' }}>Loading Form F records...</td></tr>
            ) : records.length === 0 ? (
              <tr><td colSpan={6} style={{ padding: '18px', textAlign: 'center', color: '#94A3B8' }}>No PC-PNDT Form F records persisted for {month}.</td></tr>
            ) : (
              records.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid #1E293B' }}>
                  <td style={{ padding: '10px 12px', fontWeight: 700 }}>{r.formSerialNumber}</td>
                  <td style={{ padding: '10px 12px' }}>{r.procedureDate}</td>
                  <td style={{ padding: '10px 12px' }}>{r.patientName} ({r.patientAge}y)</td>
                  <td style={{ padding: '10px 12px' }}>{r.sonologistName} ({r.sonologistRegNo})</td>
                  <td style={{ padding: '10px 12px' }}>
                    <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: r.status === 'FINALIZED' ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)', color: r.status === 'FINALIZED' ? '#6EE7B7' : '#FDE68A' }}>
                      {r.status}
                    </span>
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <button
                      type="button"
                      onClick={() => handleDownloadSinglePdf(r)}
                      style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #38BDF8', backgroundColor: 'transparent', color: '#38BDF8', fontSize: '0.75rem', cursor: 'pointer' }}
                    >
                      Form F PDF
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
