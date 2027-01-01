import React, { useState, useRef } from 'react';
import { type Language } from '../i18n.js';
import { patientApiService, type ScannedParchiRecord } from '../services/patient-api.js';
import { secureFetch } from '../utils/secure-fetch.js';

export interface PaperParchiScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  onRecordSaved: (record: ScannedParchiRecord) => void;
}

export const PaperParchiScannerModal: React.FC<PaperParchiScannerModalProps> = ({
  isOpen,
  onClose,
  language,
  onRecordSaved
}) => {
  const [scanStep, setScanStep] = useState<'CAPTURE' | 'PROCESSING' | 'REVIEW'>('CAPTURE');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Extracted record state strictly from backend OCR response (zero fabricated defaults)
  const [extractedDoctor, setExtractedDoctor] = useState('');
  const [extractedClinic, setExtractedClinic] = useState('');
  const [extractedDate, setExtractedDate] = useState('');
  const [extractedDiagnosis, setExtractedDiagnosis] = useState('');
  const [providerLabel, setProviderLabel] = useState('');
  const [disclaimer, setDisclaimer] = useState('');
  const [extractedMedicines, setExtractedMedicines] = useState<
    Array<{ name: string; dosage: string; timing: string; duration: string; catalogMatched?: boolean }>
  >([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const resetToCapture = () => {
    setScanStep('CAPTURE');
    setErrorMsg(null);
  };

  const handleUploadToRealOcr = async (dataUrl: string, mimeType: string) => {
    if (!consentAccepted) {
      setErrorMsg(
        language === 'hi'
          ? 'कृपया पर्ची को AI OCR के लिए भेजने से पहले सहमति (DPDP Consent) चेक करें।'
          : 'Please accept DPDP consent before uploading your prescription image for AI OCR.'
      );
      return;
    }
    const base64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] || '' : dataUrl;
    if (!base64Part) {
      setErrorMsg('Invalid image file.');
      return;
    }

    setSelectedImage(dataUrl);
    setErrorMsg(null);
    setScanStep('PROCESSING');

    try {
      const res = await secureFetch('/api/v1/patient/prescriptions/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64Part,
          mimeType,
          consentAccepted: true
        })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        const msg =
          json?.error?.message ||
          json?.message ||
          (res.status === 503
            ? 'Live AI OCR is not configured on this server (missing OCR_VISION_PROVIDER=GEMINI_VISION / GEMINI_API_KEY). No fake prescription was generated.'
            : `OCR request failed (HTTP ${res.status}).`);
        setErrorMsg(msg);
        setScanStep('CAPTURE');
        return;
      }

      const d = json.data;
      setExtractedDoctor(String(d.doctorName || ''));
      setExtractedClinic(String(d.clinicHospital || ''));
      setExtractedDate(String(d.consultationDate || ''));
      setExtractedDiagnosis(String(d.diagnosis || ''));
      setProviderLabel(String(d.provider || 'GEMINI_VISION'));
      setDisclaimer(
        String(
          d.disclaimer ||
            'AI-assisted extraction only. Verify every medicine and dose against the physical prescription or with your pharmacist/doctor.'
        )
      );
      setExtractedMedicines(
        Array.isArray(d.medicines)
          ? d.medicines.map((m: Record<string, unknown>) => ({
              name: String(m['name'] || ''),
              dosage: String(m['dosage'] || ''),
              timing: String(m['timing'] || ''),
              duration: String(m['duration'] || ''),
              catalogMatched: Boolean(m['catalogMatched'])
            }))
          : []
      );
      setScanStep('REVIEW');
    } catch {
      setErrorMsg('Network error contacting prescription OCR API. No sample prescription was substituted.');
      setScanStep('CAPTURE');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setErrorMsg('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      void handleUploadToRealOcr(result, file.type);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveToTimeline = () => {
    const newRecord: ScannedParchiRecord = {
      id: `SCAN-${Date.now()}`,
      scannedAt: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      sourceType: 'CAMERA_SCAN',
      doctorName: extractedDoctor || 'Unverified Doctor',
      clinicHospital: extractedClinic || 'Unverified Clinic',
      consultationDate: extractedDate || '',
      diagnosis: extractedDiagnosis || '',
      medicines: extractedMedicines.map((m) => ({
        name: m.name,
        dosage: m.dosage,
        timing: m.timing,
        duration: m.duration
      })),
      originalImageUri: selectedImage || undefined,
      confidenceScore: 0,
      aiNotes: disclaimer || 'Patient-confirmed extraction from uploaded prescription.'
    };
    patientApiService.saveScannedParchi(newRecord);
    onRecordSaved(newRecord);
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(2, 6, 23, 0.9)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: '#0F172A',
          border: '1px solid #334155',
          borderRadius: '20px',
          padding: '20px',
          color: '#F8FAFC'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              {language === 'hi' ? 'पर्ची स्कैनर (Server AI OCR)' : 'Prescription Scanner (Server AI OCR)'}
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.72rem', color: '#94A3B8' }}>
              Fail-closed • Requires live Gemini Vision config on server
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#1E293B', border: '1px solid #334155', color: '#E2E8F0', borderRadius: '8px', padding: '4px 10px', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              marginBottom: '12px',
              borderRadius: '10px',
              border: '1px solid #EF4444',
              backgroundColor: 'rgba(239,68,68,0.14)',
              color: '#FCA5A5',
              fontSize: '0.78rem',
              lineHeight: 1.4
            }}
          >
            {errorMsg}
          </div>
        )}

        {scanStep === 'CAPTURE' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '0.78rem', color: '#CBD5E1', background: '#1E293B', padding: '10px', borderRadius: '10px' }}>
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                style={{ marginTop: '2px' }}
              />
              <span>
                {language === 'hi'
                  ? 'मैं सहमत हूँ कि मेरी पर्ची की फोटो सुरक्षित सर्वर AI OCR को भेजी जाए। मैं हर दवा और डोज़ की खुद जांच करूँगा/करूँगी।'
                  : 'DPDP Consent: I consent to sending this prescription image to server-side AI OCR and will manually verify every medicine and dose.'}
              </span>
            </label>

            <input ref={cameraInputRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" style={{ display: 'none' }} onChange={handleFileChange} />
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }} onChange={handleFileChange} />

            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              style={{ padding: '14px', borderRadius: '12px', border: 'none', backgroundColor: '#0284C7', color: '#FFF', fontWeight: 700, cursor: 'pointer' }}
            >
              {language === 'hi' ? 'कैमरा से पर्ची फोटो लें' : 'Take Prescription Photo'}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{ padding: '12px', borderRadius: '12px', border: '1px solid #334155', backgroundColor: '#1E293B', color: '#F8FAFC', fontWeight: 700, cursor: 'pointer' }}
            >
              {language === 'hi' ? 'गैलरी से फोटो चुनें (JPEG/PNG/WebP)' : 'Upload Prescription Image (JPEG/PNG/WebP)'}
            </button>

            <p style={{ margin: 0, fontSize: '0.72rem', color: '#94A3B8', textAlign: 'center' }}>
              No synthetic/demo prescriptions are generated when AI OCR is unconfigured.
            </p>
          </div>
        )}

        {scanStep === 'PROCESSING' && (
          <div style={{ padding: '36px 16px', textAlign: 'center', color: '#38BDF8', fontWeight: 700 }}>
            {language === 'hi' ? 'सर्वर OCR प्रोसेसिंग जारी है…' : 'Uploading securely to server OCR provider…'}
          </div>
        )}

        {scanStep === 'REVIEW' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '0.72rem', color: '#FDE68A', backgroundColor: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.45)', borderRadius: '8px', padding: '8px 10px' }}>
              {disclaimer} ({providerLabel})
            </div>

            <input value={extractedDoctor} onChange={(e) => setExtractedDoctor(e.target.value)} placeholder="Doctor Name" style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#FFF', fontSize: '0.82rem' }} />
            <input value={extractedClinic} onChange={(e) => setExtractedClinic(e.target.value)} placeholder="Clinic / Hospital" style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#FFF', fontSize: '0.82rem' }} />
            <input value={extractedDate} onChange={(e) => setExtractedDate(e.target.value)} placeholder="Consultation Date" style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#FFF', fontSize: '0.82rem' }} />
            <input value={extractedDiagnosis} onChange={(e) => setExtractedDiagnosis(e.target.value)} placeholder="Diagnosis" style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #334155', background: '#1E293B', color: '#FFF', fontSize: '0.82rem' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <strong style={{ fontSize: '0.78rem', color: '#CBD5E1' }}>Extracted Medicines ({extractedMedicines.length}) — Verify Manually</strong>
              {extractedMedicines.length === 0 ? (
                <div style={{ fontSize: '0.76rem', color: '#94A3B8' }}>No structured medicines extracted.</div>
              ) : (
                extractedMedicines.map((m, idx) => (
                  <div key={idx} style={{ background: '#1E293B', border: '1px solid #334155', borderRadius: '8px', padding: '8px', fontSize: '0.78rem' }}>
                    <div style={{ fontWeight: 700, color: '#F8FAFC' }}>{m.name}</div>
                    <div style={{ color: '#94A3B8' }}>{[m.dosage, m.timing, m.duration].filter(Boolean).join(' • ') || 'Verify dose manually'}</div>
                    <div style={{ color: m.catalogMatched ? '#34D399' : '#FBBF24', fontSize: '0.7rem' }}>
                      {m.catalogMatched ? 'Matched in medication catalog — confirm visually' : 'Not matched in catalog — pharmacist check required'}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
              <button type="button" onClick={resetToCapture} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid #334155', background: '#1E293B', color: '#E2E8F0', fontWeight: 700, cursor: 'pointer' }}>
                Scan Again
              </button>
              <button type="button" onClick={handleSaveToTimeline} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#059669', color: '#FFF', fontWeight: 700, cursor: 'pointer' }}>
                Confirm &amp; Save
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
