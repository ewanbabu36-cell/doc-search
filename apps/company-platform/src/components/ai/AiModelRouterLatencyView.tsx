import React from 'react';
import { Card, Badge, TableContainer, Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@docsearch/ui-kit';

export const AiModelRouterLatencyView: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div role="status" data-preview-only="true" style={{ padding: '10px 14px', borderRadius: '8px', border: '1px solid rgba(245, 158, 11, 0.5)', backgroundColor: 'rgba(245, 158, 11, 0.12)', color: '#FDE68A', fontSize: '0.8rem', fontWeight: 700 }}>
        CONFIGURATION OVERVIEW ONLY — Live external latency/SLA telemetry is not wired. Previously fabricated Med-PaLM 2, Claude, GPT-4o &amp; H100 uptime metrics were removed.
      </div>

      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ds-color-text-primary)' }}>
            LLM Provider Configuration &amp; Fail-Closed Router
          </h2>
          <Badge variant="warning">Env-Gated Adapter</Badge>
        </div>
        <p style={{ margin: '4px 0 0', fontSize: '0.8125rem', color: 'var(--ds-color-text-muted)' }}>
          Actual provider classes implemented in <code>apps/api-gateway/src/ai/provider-interface.ts</code>.
        </p>
      </div>

      <Card title="Configured Providers in Codebase" padding="none">
        <TableContainer style={{ border: 'none', borderRadius: '0' }}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider Class</TableHead>
                <TableHead>Model / Runtime</TableHead>
                <TableHead>Required Env Variable</TableHead>
                <TableHead>Measured Latency</TableHead>
                <TableHead style={{ textAlign: 'right' }}>Behavior When Unset</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell><strong>GeminiModelProvider</strong></TableCell>
                <TableCell><code>gemini-2.5-flash</code> / <code>gemini-2.5-pro</code> (<code>@google/genai</code>)</TableCell>
                <TableCell><code>GEMINI_API_KEY</code></TableCell>
                <TableCell>Not yet measured</TableCell>
                <TableCell style={{ textAlign: 'right' }}><Badge variant="warning">Falls back to 503</Badge></TableCell>
              </TableRow>
              <TableRow>
                <TableCell><strong>UnconfiguredModelProvider</strong></TableCell>
                <TableCell>Default fail-closed adapter</TableCell>
                <TableCell>None</TableCell>
                <TableCell>—</TableCell>
                <TableCell style={{ textAlign: 'right' }}><Badge variant="danger">HTTP 503</Badge></TableCell>
              </TableRow>
              <TableRow>
                <TableCell><strong>Whisper STT Wrapper</strong></TableCell>
                <TableCell>Optional local Python Whisper CLI</TableCell>
                <TableCell>Local Whisper binary</TableCell>
                <TableCell>Unverified on prod host</TableCell>
                <TableCell style={{ textAlign: 'right' }}><Badge variant="neutral">Disabled by default</Badge></TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </TableContainer>
      </Card>
    </div>
  );
};
