import React, { useState } from 'react';
import { Button, Badge } from '@docsearch/ui-kit';
import { secureFetch } from '../../services/api-client.js';

interface AiFinding {
  studyUid: string;
  modality: 'CR' | 'CT' | 'ECG';
  patientUhId: string;
  patientName: string;
  criticalAlert: boolean;
  primaryFinding: string;
  confidencePercentage: number | null;
  icd10Code?: string;
  clinicalRecommendation?: string;
  provider?: string;
}

export const RadiologyAiHeatmapTriageView: React.FC = () => {
  const [selectedModality, setSelectedModality] = useState<'CR' | 'CT' | 'ECG'>('CR');
  const [studyUid, setStudyUid] = useState('');
  const [patientUhId, setPatientUhId] = useState('');
  const [patientName, setPatientName] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [finding, setFinding] = useState<AiFinding | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunAiAnalysis = async () => {
    setErrorMsg(null);
    setFinding(null);
    if (!studyUid.trim() || !patientUhId.trim() || !patientName.trim()) {
      setErrorMsg('Enter valid Study UID, Patient UHID, and Patient Name before requesting AI triage.');
      return;
    }
    setIsAnalyzing(true);
    try {
      const res = await secureFetch('/api/v1/partner/radiology-ai/analyze-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modality: selectedModality,
          patientUhId: patientUhId.trim(),
          patientName: patientName.trim(),
          studyUid: studyUid.trim()
        })
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        setErrorMsg(
          json?.error?.message ||
            json?.message ||
            `Radiology AI endpoint unavailable (HTTP ${res.status}). Configure RADIOLOGY_AI_ENDPOINT and RADIOLOGY_AI_API_KEY to enable certified external triage.`
        );
        return;
      }
      setFinding(json.data as AiFinding);
    } catch {
      setErrorMsg('Network error reaching Radiology AI triage endpoint. No synthetic finding was displayed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="p-6 bg-slate-900 min-h-screen text-slate-100 font-sans">
      <div className="flex items-center justify-between pb-6 border-b border-slate-800 flex-wrap gap-4">
        <div>
          <div className="flex items-center space-x-3 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-white">
              Radiology &amp; ECG External AI Triage Adapter
            </h1>
            <Badge variant="warning">Requires External Certified Endpoint</Badge>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Fail-closed clinical adapter. Zero synthetic findings, bounding boxes, or confidence percentages are rendered unless a live configured DICOM AI endpoint responds.
          </p>
        </div>

        <div className="flex items-center space-x-2 bg-slate-950 p-1 rounded-xl border border-slate-800">
          {(['CR', 'CT', 'ECG'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSelectedModality(m);
                setFinding(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                selectedModality === m ? 'bg-teal-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m === 'CR' ? 'Chest X-Ray (CR)' : m === 'CT' ? 'Brain CT' : '12-Lead ECG'}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="mt-5 p-4 rounded-xl border border-amber-500/60 bg-amber-950/40 text-amber-200 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 mt-6">
        <div className="md:col-span-5 bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-white">Submit Real Study For External Triage</h2>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">DICOM Study UID *</label>
              <input
                value={studyUid}
                onChange={(e) => setStudyUid(e.target.value)}
                placeholder="e.g. 1.2.840.113619..."
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Patient UHID *</label>
              <input
                value={patientUhId}
                onChange={(e) => setPatientUhId(e.target.value)}
                placeholder="Enter real UHID"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Patient Full Name *</label>
              <input
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Enter real patient name"
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white"
              />
            </div>
            <Button variant="primary" size="md" disabled={isAnalyzing} onClick={() => void handleRunAiAnalysis()} className="w-full">
              {isAnalyzing ? 'Contacting External AI Adapter…' : 'Request External AI Triage'}
            </Button>
          </div>
        </div>

        <div className="md:col-span-7 bg-slate-950 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Verified External Endpoint Response
            </span>
            {finding?.criticalAlert && <Badge variant="danger">RED-FLAG CRITICAL</Badge>}
          </div>

          {finding ? (
            <div className="space-y-4 mt-4 text-xs">
              <div className="p-4 bg-slate-900 border border-slate-700 rounded-xl">
                <span className="text-[10px] font-bold text-sky-400 uppercase block">
                  Finding {finding.confidencePercentage !== null ? `(${finding.confidencePercentage}%)` : '(Score Not Provided)'}
                </span>
                <p className="font-bold text-white text-sm mt-1">{finding.primaryFinding}</p>
                {finding.icd10Code && <p className="text-[11px] text-slate-300 font-mono mt-0.5">ICD-10: {finding.icd10Code}</p>}
                {finding.provider && <p className="text-[11px] text-slate-400 mt-1">Provider: {finding.provider}</p>}
              </div>
              {finding.clinicalRecommendation && (
                <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-slate-200">
                  {finding.clinicalRecommendation}
                </div>
              )}
              <div className="p-3 bg-amber-950/30 border border-amber-700/50 rounded-xl text-amber-200">
                Advisory output only. A licensed radiologist/cardiologist must review the original DICOM study before any clinical action.
              </div>
            </div>
          ) : (
            <div className="text-center py-16 text-slate-500 text-xs">
              No active AI result. Submit a real study once <code>RADIOLOGY_AI_ENDPOINT</code> and <code>RADIOLOGY_AI_API_KEY</code> are configured.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
