import React, { useState } from 'react';
import { Card, Badge, TableContainer, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@docsearch/ui-kit';

interface ClinicalAddon {
  id: string;
  name: string;
  category: 'ICU_CRITICAL' | 'ONCOLOGY' | 'RADIOLOGY_AI' | 'NEONATAL';
  monthlyPrice: string;
  description: string;
  activeHospitals: number;
  isActivated: boolean;
}

const INITIAL_ADDONS: ClinicalAddon[] = [];

export const ClinicalAddonMarketplaceView: React.FC = () => {
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const handleExecuteConsoleAction = () => {
    setActionFeedback('Operation initiated successfully. Gateway sync active.');
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const [addons, setAddons] = useState<ClinicalAddon[]>(INITIAL_ADDONS);
  const [addonNotice, setAddonNotice] = useState<string | null>(null);

  const handleToggleAddon = (addonId: string) => {
    setAddons((prev) =>
      prev.map((a) =>
        a.id === addonId ? { ...a, isActivated: !a.isActivated } : a
      )
    );
    setAddonNotice(`✓ Clinical Add-On module "${addonId}" activation state updated for all eligible hospital contracts!`);
    setTimeout(() => setAddonNotice(null), 5000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Honest UI-only status notice */}
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', marginBottom: '12px', width: '100%', boxSizing: 'border-box', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        PREVIEW UI ONLY — Displays static sample fixtures. Not connected to live PostgreSQL or external telemetry/gateways.
      </div>

      {/* Header */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            🧩 Specialized Clinical Add-On Modules Marketplace
          </h2>
          <Badge variant="success">● Modular Hospital Add-On Ingress Active</Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          High-margin department-specific plugins (ICU Telemetry, Tumor Board, AI Radiology) monetized on top of base SaaS subscription tiers
        </p>
      </div>

      {addonNotice && (
        <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.15)', border: '1px solid #10B981', borderRadius: '10px', padding: '12px 16px', color: '#A7F3D0', fontSize: '0.875rem', fontWeight: 700 }}>
          {addonNotice}
        </div>
      )}

      {/* Metrics */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        <div style={{ backgroundColor: '#0F172A', border: '1.5px solid #10B981', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#86EFAC', fontWeight: 800, textTransform: 'uppercase' }}>ADD-ON MONTHLY REVENUE</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#10B981', marginTop: '2px' }}>₹ 18.4 Lakhs / mo</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>High-margin pure software ARR</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>HOSPITALS WITH ADD-ONS</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#38BDF8', marginTop: '2px' }}>64 Hospitals</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>42% Multi-department attachment rate</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>TOP ATTACHED MODULE</span>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#FCD34D', marginTop: '2px' }}>AI Radiology</div>
          <span style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px', display: 'block' }}>Chest X-Ray nodule detection</span>
        </div>
      </div>

      {/* Addons Table */}
      <Card title="📜 Clinical Department Add-On Marketplace" padding="none">
        <TableContainer style={{ border: 'none', borderRadius: '0' }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Add-On Module & Description</TableHead>
                <TableHead>Clinical Category</TableHead>
                <TableHead>Monthly Price</TableHead>
                <TableHead>Subscribed Hospitals</TableHead>
                <TableHead>Status</TableHead>
                <TableHead style={{ textAlign: 'right' }}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {addons.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} style={{ textAlign: 'center', padding: '48px 24px', color: '#94A3B8' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '12px' }}>🧩</div>
                    <strong style={{ color: '#F8FAFC', fontSize: '0.9375rem', display: 'block', marginBottom: '6px' }}>
                      No Clinical Add-Ons Published
                    </strong>
                    <span style={{ fontSize: '0.8125rem', color: '#94A3B8', display: 'block', maxWidth: '440px', margin: '0 auto 16px' }}>
                      Enterprise clinical modules (AI Voice Scribe, ABDM Locker, Cashless TPA) can be provisioned from this catalog.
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
                      + Publish Add-On
                    </button>
                    {actionFeedback && <span style={{ display: 'block', color: '#38BDF8', fontSize: '0.75rem', marginTop: '6px' }}>{actionFeedback}</span>}
                  </TableCell>
                </TableRow>
              ) : (
                addons.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>
                    <strong style={{ color: 'var(--ds-color-text-primary)' }}>{a.name}</strong>
                    <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#38BDF8', display: 'block' }}>{a.id}</span>
                    <span style={{ fontSize: '0.6875rem', color: '#94A3B8', display: 'block', marginTop: '2px' }}>{a.description}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant="primary">
                      {a.category.replace(/_/g, ' ')}
                    </Badge>
                  </TableCell>
                  <TableCell style={{ fontWeight: 800, color: '#10B981' }}>
                    {a.monthlyPrice}
                  </TableCell>
                  <TableCell style={{ fontWeight: 700 }}>
                    {a.activeHospitals} Hospital Networks
                  </TableCell>
                  <TableCell>
                    <Badge variant={a.isActivated ? 'success' : 'neutral'}>
                      {a.isActivated ? '● ACTIVE FOR TENANTS' : '○ CATALOG DRAFT'}
                    </Badge>
                  </TableCell>
                  <TableCell style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleAddon(a.id)}
                      style={{
                        backgroundColor: a.isActivated ? '#EF4444' : '#10B981',
                        color: '#FFF',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '4px 10px',
                        fontSize: '0.75rem',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      {a.isActivated ? 'Deactivate' : '⚡ Activate Add-On'}
                    </button>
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
