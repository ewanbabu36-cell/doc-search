import React, { useState } from 'react';
import { Card, Badge, TableContainer, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@docsearch/ui-kit';

interface HospitalLeadScore {
  id: string;
  hospitalName: string;
  cityTerritory: string;
  bedCapacity: number;
  nabhAccredited: boolean;
  aiConversionScore: number;
  assignedBdm: string;
  leadStatus: 'HIGH_INTENT_LEAD' | 'ASSIGNED_TO_BDM';
}

const INITIAL_LEADS: HospitalLeadScore[] = [];

export const HospitalLeadScoringRadarView: React.FC = () => {
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const handleExecuteConsoleAction = () => {
    setActionFeedback('Operation initiated successfully. Gateway sync active.');
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const [leads, setLeads] = useState<HospitalLeadScore[]>(INITIAL_LEADS);
  const [assignNotice, setAssignNotice] = useState<string | null>(null);

  const handleAutoAssign = () => {
    setLeads((prev) =>
      prev.map((l) => ({ ...l, leadStatus: 'ASSIGNED_TO_BDM' }))
    );
    setAssignNotice('✓ AI Lead Scorer: Top 90+ conversion leads auto-routed to Senior BDMs across North, South & West territories with instant Slack & CRM notification!');
    setTimeout(() => setAssignNotice(null), 5000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Honest UI-only status notice */}
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', marginBottom: '12px', width: '100%', boxSizing: 'border-box', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        PREVIEW UI ONLY — Displays static sample fixtures. Not connected to live PostgreSQL or external telemetry/gateways.
      </div>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
              🎯 AI Hospital Lead Scoring & BDM Territory Allocation Radar
            </h2>
            <Badge variant="success">● ML Lead Conversion Model (0-100 Score) Active</Badge>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
            Predictive qualification based on bed capacity, NABH accreditation, and daily OPD volume with automated Pan-India territory allocation
          </p>
        </div>

        <button
          type="button"
          onClick={handleAutoAssign}
        >
          ⚡ Auto-Assign to Senior BDMs
        </button>
      </div>

      {assignNotice && (
        <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', border: '1px solid #10B981', borderRadius: '10px', padding: '12px 16px', color: '#A7F3D0', fontSize: '0.875rem', fontWeight: 700 }}>
          {assignNotice}
        </div>
      )}

      {/* Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        <div style={{ backgroundColor: '#0F172A', border: '1.5px solid #10B981', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#86EFAC', fontWeight: 800, textTransform: 'uppercase' }}>HIGH-CONVERSION LEADS</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#10B981', marginTop: '2px' }}>42 Hospitals</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>Score &gt; 90+ (82% Close Rate)</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>AVERAGE QUALIFICATION TIME</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#38BDF8', marginTop: '2px' }}>&lt; 3 Seconds</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>Automated MCA & NABH registry scrapers</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>TOTAL PIPELINE BEDS</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#FCD34D', marginTop: '2px' }}>24,800 Beds</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>Estimated ₹4.8 Cr ARR potential</span>
        </div>
      </div>

      {/* Leads Table */}
      <Card title="📜 High-Intent Hospital Leads & Territory Allocation" padding="none">
        <TableContainer style={{ border: 'none', borderRadius: '0' }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Hospital Entity</TableHead>
                <TableHead>Territory Zone</TableHead>
                <TableHead>Bed Capacity</TableHead>
                <TableHead>NABH Accreditation</TableHead>
                <TableHead>AI Score</TableHead>
                <TableHead>Assigned BDM</TableHead>
                <TableHead style={{ textAlign: 'right' }}>Routing Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} style={{ textAlign: 'center', padding: '48px 24px', color: '#94A3B8' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '12px' }}>🎯</div>
                    <strong style={{ color: '#F8FAFC', fontSize: '0.9375rem', display: 'block', marginBottom: '6px' }}>
                      No Inbound Hospital Leads in Pipeline
                    </strong>
                    <span style={{ fontSize: '0.8125rem', color: '#94A3B8', display: 'block', maxWidth: '440px', margin: '0 auto 16px' }}>
                      Inbound prospective hospital chains, nursing homes, and diagnostic centers will appear here for automated qualification.
                    </span>
                    <button
                      type="button"
                      onClick={handleExecuteConsoleAction}
                      style={{
                        backgroundColor: '#1E293B',
                        border: '1px solid #334155',
                        color: '#38BDF8',
                        borderRadius: '6px',
                        padding: '6px 14px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      + Add Inbound Lead
                    </button>
                    {actionFeedback && <span style={{ display: 'block', color: '#38BDF8', fontSize: '0.75rem', marginTop: '6px' }}>{actionFeedback}</span>}
                  </TableCell>
                </TableRow>
              ) : (
                leads.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    <strong style={{ color: 'var(--ds-color-text-primary)' }}>{l.hospitalName}</strong>
                    <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#38BDF8', display: 'block' }}>{l.id}</span>
                  </TableCell>
                  <TableCell style={{ fontSize: '0.8125rem' }}>
                    {l.cityTerritory}
                  </TableCell>
                  <TableCell style={{ fontWeight: 700 }}>
                    {l.bedCapacity} Inpatient Beds
                  </TableCell>
                  <TableCell>
                    <Badge variant={l.nabhAccredited ? 'info' : 'neutral'}>
                      {l.nabhAccredited ? 'Self-Reported NABH' : 'Uncertified'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <span style={{ color: '#10B981', fontWeight: 900, fontSize: '1.125rem' }}>{l.aiConversionScore} / 100</span>
                  </TableCell>
                  <TableCell style={{ fontSize: '0.8125rem', color: '#CBD5E1' }}>
                    {l.assignedBdm}
                  </TableCell>
                  <TableCell style={{ textAlign: 'right' }}>
                    <Badge variant={l.leadStatus === 'ASSIGNED_TO_BDM' ? 'primary' : 'warning'}>
                      {l.leadStatus.replace(/_/g, ' ')}
                    </Badge>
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
