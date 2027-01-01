import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Card, Button, Badge } from '@docsearch/ui-kit';
import { secureFetch } from '../../services/api-client.js';

export type BedStatus = 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'RESERVED' | 'MAINTENANCE';
export type WardType = 'ALL' | 'ICU' | 'GENERAL' | 'SEMI_PRIVATE' | 'DELUXE' | 'ISOLATION';

export interface BedDetail {
  id: string;
  code: string;
  wardId: string;
  wardName: string;
  wardType: Exclude<WardType, 'ALL'>;
  status: BedStatus;
  currentPatient?: {
    uhid: string;
    name: string;
    ageGender: string;
    admittedAt: string;
    attendingDoctor: string;
    primaryDiagnosis: string;
    acuityLevel: 'STABLE' | 'MODERATE' | 'CRITICAL';
  } | undefined;
  dailyRate: number;
  hasOxygen: boolean;
  hasVentilator: boolean;
  lastCleanedAt?: string | undefined;
}

export interface InpatientBedManagementBoardProps {
  initialBeds?: BedDetail[];
  onAdmitPatient?: (bedId: string) => void;
  onTransferPatient?: (sourceBedId: string, targetBedId: string) => void;
  onDischargePatient?: (bedId: string) => void;
  onInitiateCleaning?: (bedId: string) => void;
  onCompleteCleaning?: (bedId: string) => void;
}

function inferWardType(raw: string): Exclude<WardType, 'ALL'> {
  const up = raw.toUpperCase();
  if (up.includes('ICU') || up.includes('CCU')) return 'ICU';
  if (up.includes('ISO')) return 'ISOLATION';
  if (up.includes('DELUXE') || up.includes('SUITE')) return 'DELUXE';
  if (up.includes('SEMI')) return 'SEMI_PRIVATE';
  return 'GENERAL';
}

export const InpatientBedManagementBoard: React.FC<InpatientBedManagementBoardProps> = ({
  initialBeds,
  onAdmitPatient,
  onDischargePatient,
  onInitiateCleaning,
  onCompleteCleaning
}) => {
  const [beds, setBeds] = useState<BedDetail[]>(initialBeds ?? []);
  const [selectedWard, setSelectedWard] = useState<WardType>('ALL');
  const [loading, setLoading] = useState<boolean>(!initialBeds);
  const [error, setError] = useState<string | null>(null);
  const [busyBedId, setBusyBedId] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [bedsRes, admRes] = await Promise.all([
        secureFetch('/api/v1/partner/inpatient/beds'),
        secureFetch('/api/v1/partner/inpatient/admissions?status=ADMITTED')
      ]);
      const bedsJson = (await bedsRes.json()) as { success?: boolean; data?: Array<Record<string, unknown>>; error?: { message?: string } };
      if (!bedsRes.ok || !bedsJson.success) {
        throw new Error(bedsJson?.error?.message || `Failed to load beds (HTTP ${bedsRes.status})`);
      }
      const admJson = admRes.ok
        ? ((await admRes.json()) as { data?: Array<Record<string, unknown>> })
        : { data: [] };
      const admByBed = new Map<string, Record<string, unknown>>();
      for (const a of Array.isArray(admJson.data) ? admJson.data : []) {
        const key = String(a['bedId'] || a['bedCode'] || '');
        if (key) admByBed.set(key, a);
      }

      const mapped: BedDetail[] = (Array.isArray(bedsJson.data) ? bedsJson.data : []).map((b) => {
        const id = String(b['id'] || '');
        const code = String(b['bedNumber'] || b['bedCode'] || b['code'] || id);
        const wardName = String(b['wardName'] || b['wardId'] || 'General Ward');
        const adm = admByBed.get(id) || admByBed.get(code);
        return {
          id,
          code,
          wardId: String(b['wardId'] || ''),
          wardName,
          wardType: inferWardType(String(b['wardType'] || b['bedClass'] || wardName)),
          status: (adm ? 'OCCUPIED' : String(b['status'] || 'AVAILABLE').toUpperCase()) as BedStatus,
          currentPatient: adm
            ? {
                uhid: String(adm['uhid'] || adm['patientId'] || ''),
                name: String(adm['patientName'] || 'Admitted Patient'),
                ageGender: String(adm['ageGender'] || '—'),
                admittedAt: String(adm['admittedAt'] || adm['createdAt'] || ''),
                attendingDoctor: String(adm['attendingDoctor'] || adm['doctorName'] || '—'),
                primaryDiagnosis: String(adm['primaryDiagnosis'] || adm['admissionReason'] || '—'),
                acuityLevel: (String(adm['acuityLevel'] || 'STABLE').toUpperCase() as 'STABLE' | 'MODERATE' | 'CRITICAL')
              }
            : undefined,
          dailyRate: Number(b['dailyRate'] || b['tariffPerDay'] || 0),
          hasOxygen: Boolean(b['hasOxygen'] ?? b['oxygenAvailable']),
          hasVentilator: Boolean(b['hasVentilator'] ?? b['ventilatorAvailable']),
          lastCleanedAt: b['lastCleanedAt'] ? String(b['lastCleanedAt']) : undefined
        };
      });
      setBeds(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inpatient bed board.');
      setBeds([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialBeds) {
      void loadBoard();
    }
  }, [initialBeds, loadBoard]);

  const handleTurnaround = async (bed: BedDetail, targetStatus: 'CLEANING' | 'AVAILABLE') => {
    setBusyBedId(bed.id);
    setError(null);
    try {
      const endpoint =
        targetStatus === 'CLEANING'
          ? '/api/v1/partner/bed-turnaround/dispatch-cleaning-token'
          : '/api/v1/partner/bed-turnaround/scan-bed-status';
      const res = await secureFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bedId: bed.id, bedCode: bed.code, wardName: bed.wardName, status: targetStatus })
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(j?.error?.message || `Failed to update bed status (HTTP ${res.status})`);
      }
      if (targetStatus === 'CLEANING') onInitiateCleaning?.(bed.id);
      else onCompleteCleaning?.(bed.id);
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bed turnaround action failed.');
    } finally {
      setBusyBedId(null);
    }
  };

  const filteredBeds = useMemo(
    () => (selectedWard === 'ALL' ? beds : beds.filter((b) => b.wardType === selectedWard)),
    [beds, selectedWard]
  );

  const counts = useMemo(
    () => ({
      total: beds.length,
      occupied: beds.filter((b) => b.status === 'OCCUPIED').length,
      available: beds.filter((b) => b.status === 'AVAILABLE').length,
      cleaning: beds.filter((b) => b.status === 'CLEANING').length
    }),
    [beds]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Inpatient Bed Management Board</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
            Total: {counts.total} • Occupied: {counts.occupied} • Available: {counts.available} • Cleaning: {counts.cleaning}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(['ALL', 'ICU', 'GENERAL', 'SEMI_PRIVATE', 'DELUXE', 'ISOLATION'] as WardType[]).map((w) => (
            <Button key={w} variant={selectedWard === w ? 'primary' : 'secondary'} onClick={() => setSelectedWard(w)}>
              {w}
            </Button>
          ))}
          <Button variant="secondary" onClick={() => void loadBoard()} disabled={loading}>Refresh</Button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ padding: '12px 16px', borderRadius: '8px', border: '1px solid #ef4444', backgroundColor: 'rgba(239,68,68,0.12)', color: '#fca5a5', fontSize: '0.875rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <Card title="Loading Bed Board"><div style={{ padding: '24px', color: 'var(--ds-color-text-muted)' }}>Fetching live ward and bed status from server...</div></Card>
      ) : filteredBeds.length === 0 ? (
        <Card title="No Beds Found">
          <div style={{ padding: '24px', color: 'var(--ds-color-text-muted)' }}>
            No persisted beds exist for the selected ward filter. Configure wards and beds in Inpatient Setup to populate this board.
          </div>
        </Card>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {filteredBeds.map((bed) => (
            <Card key={bed.id} title={`${bed.code} • ${bed.wardName}`}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8125rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Badge>{bed.status}</Badge>
                  <span>₹{bed.dailyRate.toLocaleString('en-IN')}/day</span>
                </div>
                {bed.currentPatient ? (
                  <div>
                    <strong>{bed.currentPatient.name}</strong> ({bed.currentPatient.uhid})
                    <div style={{ color: 'var(--ds-color-text-muted)' }}>{bed.currentPatient.primaryDiagnosis}</div>
                    <div style={{ color: 'var(--ds-color-text-muted)' }}>{bed.currentPatient.attendingDoctor}</div>
                  </div>
                ) : (
                  <div style={{ color: 'var(--ds-color-text-muted)' }}>Unoccupied</div>
                )}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                  {bed.status === 'AVAILABLE' && onAdmitPatient && (
                    <Button onClick={() => onAdmitPatient(bed.id)}>Admit</Button>
                  )}
                  {bed.status === 'OCCUPIED' && onDischargePatient && (
                    <Button variant="secondary" onClick={() => onDischargePatient(bed.id)}>Discharge</Button>
                  )}
                  {bed.status === 'AVAILABLE' && (
                    <Button variant="secondary" disabled={busyBedId === bed.id} onClick={() => void handleTurnaround(bed, 'CLEANING')}>
                      Mark Cleaning
                    </Button>
                  )}
                  {bed.status === 'CLEANING' && (
                    <Button disabled={busyBedId === bed.id} onClick={() => void handleTurnaround(bed, 'AVAILABLE')}>
                      Mark Clean
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
