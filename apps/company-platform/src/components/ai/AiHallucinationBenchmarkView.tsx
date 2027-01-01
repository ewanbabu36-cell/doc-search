import React from 'react';
import { Card, Badge } from '@docsearch/ui-kit';

export const AiHallucinationBenchmarkView: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        NOT YET EVALUATED AT SCALE — Previously hardcoded placeholder rates and unverified certification badges were removed. No clinical accuracy certification has been issued yet.
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            AI Clinical Safety Evaluation Matrix
          </h2>
          <Badge variant="warning">Pending Pilot Clinical Eval</Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          Tracks deterministic guardrail test runs and future independent CMO clinical evaluation datasets.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>CLINICAL HALLUCINATION RATE</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#FBBF24', marginTop: '4px' }}>Not Measured</div>
          <span style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '4px', display: 'block' }}>Requires live golden eval dataset &amp; CMO review</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>DOCTOR ACCEPTANCE RATE</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#FBBF24', marginTop: '4px' }}>Not Measured</div>
          <span style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '4px', display: 'block' }}>0 live hospital pilot consultations logged</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>AUTOMATED SAFETY UNIT EVALS</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#38BDF8', marginTop: '4px' }}>6 Scenarios (Repo)</div>
          <span style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '4px', display: 'block' }}>tests/clinical/ai-scribe-safety-eval.mjs</span>
        </div>

        <div style={{ backgroundColor: '#0F172A', border: '1px solid #334155', borderRadius: '12px', padding: '16px' }}>
          <span style={{ fontSize: '0.6875rem', color: '#94A3B8', fontWeight: 800, textTransform: 'uppercase' }}>CMO SIGN-OFF</span>
          <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#F87171', marginTop: '4px' }}>Pending</div>
          <span style={{ fontSize: '0.74rem', color: '#94A3B8', marginTop: '4px', display: 'block' }}>External clinical board review required</span>
        </div>
      </div>

      <Card title="Current Deterministic Safety Guardrails (Real Code)" padding="md">
        <ul style={{ margin: 0, paddingLeft: '20px', color: '#CBD5E1', fontSize: '0.84rem', lineHeight: 1.7 }}>
          <li><strong>Allergy / Renal / Duplicate Therapy Interlocks:</strong> Implemented in <code>AiScribeExtractionService.ts</code>.</li>
          <li><strong>Mandatory Doctor Sign-Off:</strong> Unsigned FHIR bundles are hard-blocked (<code>HTTP 409 DOCTOR_SIGN_OFF_REQUIRED</code>).</li>
          <li><strong>PHI Redaction &amp; DPDP Consent Gate:</strong> Consent required before sending text/images to configured LLM providers.</li>
          <li><strong>Fail-Closed Default:</strong> Unconfigured AI endpoints return <code>HTTP 503 FEATURE_NOT_CONFIGURED</code>.</li>
        </ul>
      </Card>
    </div>
  );
};
