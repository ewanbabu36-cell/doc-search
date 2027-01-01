import * as Sentry from '@sentry/node';
import client from 'prom-client';
import { trace, type Tracer } from '@opentelemetry/api';
import { NodeTracerProvider, BatchSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { createLogger } from '@docsearch/shared-core';

const logger = createLogger('observability');

const SENSITIVE_KEY_RE =
  /pass(word)?|secret|token|authorization|cookie|set-cookie|apikey|api_key|aadhaar|abha|phone|mobile|transcript|clinicalnote|soap|prescription|patientname|dob|email|ssn/i;

export function scrubPhiAndSecrets(input: unknown, depth = 0): unknown {
  if (depth > 6 || input === null || input === undefined) return input;
  if (typeof input === 'string') {
    // Redact Bearer tokens and 12-digit Aadhaar-like numbers
    return input
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, '[REDACTED_ID]')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');
  }
  if (Array.isArray(input)) {
    return input.map((item) => scrubPhiAndSecrets(item, depth + 1));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubPhiAndSecrets(v, depth + 1);
      }
    }
    return out;
  }
  return input;
}

export const metricsRegistry = new client.Registry();
client.collectDefaultMetrics({ register: metricsRegistry, prefix: 'docsearch_' });

export const httpRequestsTotal = new client.Counter({
  name: 'docsearch_http_requests_total',
  help: 'Total HTTP requests handled by API gateway',
  labelNames: ['method', 'route', 'status_code'] as const,
  registers: [metricsRegistry]
});

export const httpRequestDurationSeconds = new client.Histogram({
  name: 'docsearch_http_request_duration_seconds',
  help: 'HTTP request latency histogram',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry]
});

export const authRlsFailuresTotal = new client.Counter({
  name: 'docsearch_auth_rls_failures_total',
  help: 'Authentication, authorization, or PostgreSQL RLS failures',
  labelNames: ['type'] as const,
  registers: [metricsRegistry]
});

let initialized = false;
let tracerProvider: NodeTracerProvider | null = null;
let sentryEnabled = false;

export function initObservability(): { sentryEnabled: boolean; otelEnabled: boolean } {
  if (initialized) {
    return { sentryEnabled, otelEnabled: Boolean(tracerProvider) };
  }
  initialized = true;

  const sentryDsn = process.env['SENTRY_DSN']?.trim();
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: process.env['NODE_ENV'] || 'development',
      tracesSampleRate: Number(process.env['SENTRY_TRACES_SAMPLE_RATE'] || '0.05'),
      beforeSend(event) {
        if (event.request) {
          event.request.headers = scrubPhiAndSecrets(event.request.headers) as Record<string, string>;
          delete event.request.cookies;
          event.request.data = '[REDACTED_BODY]';
        }
        if (event.extra) {
          event.extra = scrubPhiAndSecrets(event.extra) as Record<string, unknown>;
        }
        if (event.message) {
          event.message = String(scrubPhiAndSecrets(event.message));
        }
        return event;
      }
    });
    sentryEnabled = true;
    logger.info('[OBS] Sentry initialized with strict PHI/secret scrubbing.');
  }

  const otlpEndpoint = process.env['OTEL_EXPORTER_OTLP_ENDPOINT']?.trim();
  if (otlpEndpoint) {
    const exporter = new OTLPTraceExporter({ url: otlpEndpoint });
    tracerProvider = new NodeTracerProvider({
      spanProcessors: [new BatchSpanProcessor(exporter)]
    });
    tracerProvider.register();
    logger.info('[OBS] OpenTelemetry OTLP HTTP tracing initialized.');
  }

  return { sentryEnabled, otelEnabled: Boolean(tracerProvider) };
}

export function getTracer(): Tracer {
  return trace.getTracer('docsearch-api-gateway');
}

export function captureSafeException(err: unknown, context?: Record<string, unknown>): void {
  if (!sentryEnabled) return;
  if (context) {
    Sentry.withScope((scope) => {
      scope.setExtras(scrubPhiAndSecrets(context) as Record<string, unknown>);
      Sentry.captureException(err);
    });
    return;
  }
  Sentry.captureException(err);
}

export async function shutdownObservability(): Promise<void> {
  if (tracerProvider) {
    await tracerProvider.shutdown().catch(() => {});
  }
  if (sentryEnabled) {
    await Sentry.close(2000).catch(() => {});
  }
}
