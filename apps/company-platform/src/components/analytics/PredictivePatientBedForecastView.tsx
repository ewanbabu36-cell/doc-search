import React from 'react';
import { Card, Badge } from '@docsearch/ui-kit';

export const PredictivePatientBedForecastView: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        NOT CONNECTED — Previously hardcoded Prophet ML forecast projections and placeholder hospital figures were removed. Live forecasting requires historical admission telemetry.
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            Predictive Patient Flow &amp; Bed Capacity Forecaster
          </h2>
          <Badge variant="warning">Model Not Trained / Telemetry Pending</Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          7-day OPD/IPD/ICU projections will render here once sufficient anonymized PostgreSQL encounter and admission history is accumulated from active hospitals.
        </p>
      </div>

      <Card title="Prerequisites Before Enabling Forecasting" padding="md">
        <ul style={{ margin: 0, paddingLeft: '20px', color: '#CBD5E1', fontSize: '0.84rem', lineHeight: 1.7 }}>
          <li>Minimum 90 days of continuous live OPD encounter and IPD admission/discharge timestamps in PostgreSQL 18.</li>
          <li>Time-series forecasting worker (baseline EWMA/seasonal decomposition) validated against holdout error (MAE/MAPE).</li>
          <li>Tenant-isolated read views preserving <code>FORCE ROW LEVEL SECURITY</code>.</li>
        </ul>
      </Card>
    </div>
  );
};
