import React, { useState, useEffect, useCallback } from 'react';
import { Card, Button, Badge } from '@docsearch/ui-kit';
import { secureFetch } from '../../services/api-client.js';

export type AsaPacScore = 'ASA_I' | 'ASA_II' | 'ASA_III' | 'ASA_IV' | 'ASA_V' | 'ASA_VI' | 'ASA_E';
export type SurgeryStatus = 'SCHEDULED' | 'PRE_OP' | 'SIGN_IN' | 'ANESTHESIA' | 'TIME_OUT' | 'INTRA_OP' | 'SIGN_OUT' | 'RECOVERY' | 'COMPLETED';

export interface SurgicalCase {
  id: string;
  otRoom: string;
  patientName: string;
  uhid: string;
  ageGender: string;
  procedureName: string;
  leadSurgeon: string;
  anesthesiologist: string;
  scrubNurse: string;
  pacScore: AsaPacScore;
  scheduledTime: string;
  status: SurgeryStatus;
  checklistState: {
    signInCompleted: boolean;
    timeOutCompleted: boolean;
    signOutCompleted: boolean;
  };
  bloodUnitsCrossMatched: number;
  anesthesiaType: string;
}

function mapScheduleRow(r: Record<string, unknown>): SurgicalCase {
  return {
    id: String(r['id'] || r['scheduleId'] || ''),
    otRoom: String(r['otRoomName'] || r['otRoomId'] || 'Unassigned'),
    patientName: String(r['patientName'] || 'Unknown Patient'),
    uhid: String(r['uhid'] || r['patientId'] || ''),
    ageGender: String(r['ageGender'] || '—'),
    procedureName: String(r['procedureName'] || r['surgeryName'] || 'Scheduled Procedure'),
    leadSurgeon: String(r['surgeonName'] || r['leadSurgeonId'] || 'Unassigned'),
    anesthesiologist: String(r['anaesthetistName'] || r['anaesthetistId'] || 'Unassigned'),
    scrubNurse: String(r['scrubNurse'] || '—'),
    pacScore: (String(r['asaGrade'] || r['pacScore'] || 'ASA_I') as AsaPacScore),
    scheduledTime: String(r['scheduledStartTime'] || r['scheduledDate'] || '—'),
    status: (String(r['status'] || 'SCHEDULED') as SurgeryStatus),
    checklistState: {
      signInCompleted: Boolean(r['signInCompleted']),
      timeOutCompleted: Boolean(r['timeOutCompleted']),
      signOutCompleted: Boolean(r['signOutCompleted'])
    },
    bloodUnitsCrossMatched: Number(r['bloodUnitsCrossMatched'] || 0),
    anesthesiaType: String(r['anesthesiaType'] || '—')
  };
}

export const OperationTheatreManagerView: React.FC = () => {
  const [surgicalCases, setSurgicalCases] = useState<SurgicalCase[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [savingPhase, setSavingPhase] = useState<string | null>(null);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/partner/ot/schedules');
      const json = (await res.json()) as { success?: boolean; data?: Array<Record<string, unknown>>; error?: { message?: string } };
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || `Failed to load OT schedules (HTTP ${res.status})`);
      }
      const mapped = (Array.isArray(json.data) ? json.data : []).map(mapScheduleRow);
      setSurgicalCases(mapped);
      setSelectedCaseId((prev) => (prev && mapped.some((c) => c.id === prev) ? prev : mapped[0]?.id || ''));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Operation Theatre schedules.');
      setSurgicalCases([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const activeCase = surgicalCases.find((c) => c.id === selectedCaseId) || surgicalCases[0];

  const handleToggleChecklistStep = async (phase: 'SIGN_IN' | 'TIME_OUT' | 'SIGN_OUT') => {
    if (!activeCase) return;
    setSavingPhase(phase);
    setError(null);
    try {
      const res = await secureFetch('/api/v1/partner/ot-safety/checklist/phase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduleId: activeCase.id,
          caseId: activeCase.id,
          phase,
          verifiedBy: 'OT_CLINICAL_TEAM'
        })
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: { message?: string } };
      if (!res.ok || json.success === false) {
        throw new Error(json?.error?.message || `Checklist phase ${phase} failed (HTTP ${res.status})`);
      }
      await loadSchedules();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to record ${phase} checklist phase.`);
    } finally {
      setSavingPhase(null);
    }
  };

  const getStatusColor = (status: SurgeryStatus) => {
    switch (status) {
      case 'INTRA_OP': return '#ef4444';
      case 'SIGN_IN':
      case 'TIME_OUT': return '#f59e0b';
      case 'RECOVERY': return '#8b5cf6';
      case 'COMPLETED': return '#10b981';
      default: return '#3b82f6';
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Operation Theatre & WHO Safety Checklist</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
            Live persisted surgical schedules and WHO Sign-In / Time-Out / Sign-Out verification
          </p>
        </div>
        <Button variant="secondary" onClick={() => void loadSchedules()} disabled={loading}>
          {loading ? 'Refreshing...' : 'Refresh Schedules'}
        </Button>
      </div>

      {error && (
        <div role="alert" style={{ padding: '12px 16px', borderRadius: '8px', border: '1px solid #ef4444', backgroundColor: 'rgba(239,68,68,0.12)', color: '#fca5a5', fontSize: '0.875rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <Card title="Loading Surgical Schedules"><div style={{ padding: '24px', color: 'var(--ds-color-text-muted)' }}>Loading live OT schedule records...</div></Card>
      ) : surgicalCases.length === 0 ? (
        <Card title="No Scheduled Surgeries">
          <div style={{ padding: '24px', color: 'var(--ds-color-text-muted)' }}>
            No persisted Operation Theatre schedules were found for this facility. Book a surgery case to begin WHO safety checklist tracking.
          </div>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) 2fr', gap: '16px' }}>
          <Card title={`Active OT Cases (${surgicalCases.length})`}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {surgicalCases.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCaseId(c.id)}
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    borderRadius: '8px',
                    border: c.id === activeCase?.id ? '2px solid #3b82f6' : '1px solid var(--ds-color-border)',
                    background: 'transparent',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{c.patientName}</strong>
                    <Badge style={{ backgroundColor: getStatusColor(c.status), color: '#fff' }}>{c.status}</Badge>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--ds-color-text-muted)', marginTop: '4px' }}>
                    {c.otRoom} • {c.procedureName}
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {activeCase && (
            <Card title={`${activeCase.procedureName} — ${activeCase.patientName}`}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '16px', fontSize: '0.8125rem' }}>
                <div><strong>OT Room:</strong> {activeCase.otRoom}</div>
                <div><strong>Surgeon:</strong> {activeCase.leadSurgeon}</div>
                <div><strong>Anesthesia:</strong> {activeCase.anesthesiologist}</div>
                <div><strong>ASA / PAC:</strong> {activeCase.pacScore}</div>
                <div><strong>Schedule:</strong> {activeCase.scheduledTime}</div>
                <div><strong>UHID:</strong> {activeCase.uhid}</div>
              </div>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                {(['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'] as const).map((phase) => {
                  const done =
                    phase === 'SIGN_IN' ? activeCase.checklistState.signInCompleted
                    : phase === 'TIME_OUT' ? activeCase.checklistState.timeOutCompleted
                    : activeCase.checklistState.signOutCompleted;
                  return (
                    <Button
                      key={phase}
                      variant={done ? 'secondary' : 'primary'}
                      disabled={done || savingPhase !== null}
                      onClick={() => void handleToggleChecklistStep(phase)}
                    >
                      {done ? `✓ ${phase} Recorded` : savingPhase === phase ? `Saving ${phase}...` : `Complete ${phase}`}
                    </Button>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
