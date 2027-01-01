import React from 'react';
import { Card, Badge } from '@docsearch/ui-kit';

export const AiWhatsAppEngagementBroadcasterView: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        NOT CONFIGURED — Simulated WhatsApp blast dispatch, hardcoded delivery/open metrics, and localStorage campaign storage have been disabled.
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            WhatsApp Healthcare Engagement Broadcaster
          </h2>
          <Badge variant="warning">Meta Cloud API Credentials Required</Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          Configure live Meta WhatsApp Business Cloud API credentials on the API Gateway before launching patient broadcasts.
        </p>
      </div>

      <Card title="Required Server Configuration" padding="md">
        <ul style={{ margin: 0, paddingLeft: '20px', color: '#CBD5E1', fontSize: '0.84rem', lineHeight: 1.7 }}>
          <li><code>META_WA_ACCESS_TOKEN</code>, <code>META_WA_PHONE_NUMBER_ID</code>, <code>META_WA_APP_SECRET</code>, and <code>META_WA_WEBHOOK_VERIFY_TOKEN</code>.</li>
          <li>Pre-approved Meta message templates + explicit DPDP opt-in consent record per recipient mobile number.</li>
          <li>Backend delivery telemetry persisted in PostgreSQL via signed Meta webhook callbacks (no fabricated open rates).</li>
        </ul>
      </Card>
    </div>
  );
};
