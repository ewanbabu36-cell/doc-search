import { desc, count } from '@docsearch/database';
import {
  getDatabase,
  analyticsReports,
  systemInsights,
  partnerProfiles,
  consultations,
  fhirBundlesRepository
} from '@docsearch/database';
import { createLogger } from '@docsearch/shared-core';
import { metricsRegistry } from '../../observability/telemetry.js';

const logger = createLogger('analytics-repository');

export class AnalyticsRepository {
  async getReports(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('AnalyticsRepository.getReports called without active database connection.');
      return [];
    }
    try {
      return await dbClient.select().from(analyticsReports).orderBy(desc(analyticsReports.createdAt));
    } catch (err) {
      logger.error('Failed to query analytics_reports', err);
      throw err;
    }
  }

  async getInsights(dbClient = getDatabase()) {
    if (!dbClient) {
      logger.warn('AnalyticsRepository.getInsights called without active database connection.');
      return [];
    }
    try {
      return await dbClient.select().from(systemInsights);
    } catch (err) {
      logger.error('Failed to query system_insights', err);
      throw err;
    }
  }

  async getUsageMetrics(_category?: string, dbClient = getDatabase()) {
    let partnersCount = 0;
    let consultCount = 0;
    let fhirCount = 0;

    if (!dbClient) {
      logger.warn('AnalyticsRepository.getUsageMetrics called without active database connection.');
    } else {
      const [p] = await dbClient.select({ val: count() }).from(partnerProfiles);
      if (p && typeof p.val === 'number') partnersCount = p.val;
      const [c] = await dbClient.select({ val: count() }).from(consultations);
      if (c && typeof c.val === 'number') consultCount = c.val;
      const [f] = await dbClient.select({ val: count() }).from(fhirBundlesRepository);
      if (f && typeof f.val === 'number') fhirCount = f.val;
    }

    return [
      { id: 'pum-01', metricName: 'Total Active Healthcare Partners', category: 'PARTNERS', currentValue: partnersCount, previousPeriodValue: null, changePercent: null, unit: 'COUNT', status: partnersCount > 0 ? 'HEALTHY' : 'NO_DATA', recordedAt: new Date().toISOString() },
      { id: 'pum-02', metricName: 'Total Outpatient Consultations', category: 'CLINICAL', currentValue: consultCount, previousPeriodValue: null, changePercent: null, unit: 'CONSULTATIONS', status: consultCount > 0 ? 'HEALTHY' : 'NO_DATA', recordedAt: new Date().toISOString() },
      { id: 'pum-03', metricName: 'FHIR R4 Bundles Generated (ABDM)', category: 'PLATFORM', currentValue: fhirCount, previousPeriodValue: null, changePercent: null, unit: 'RECORDS', status: fhirCount > 0 ? 'HEALTHY' : 'NO_DATA', recordedAt: new Date().toISOString() }
    ];
  }

  async getCrossTenantAggregates(dbClient = getDatabase()) {
    let consultCount = 0;
    if (dbClient) {
      const [c] = await dbClient.select({ val: count() }).from(consultations);
      if (c && typeof c.val === 'number') consultCount = c.val;
    }
    return [
      { id: 'cta-01', metricKey: 'TOTAL_CONSULTATIONS', displayName: 'Total Platform Consultations', aggregatedValue: consultCount, unit: 'COUNT', sampleWindowMinutes: 1440, computedAt: new Date().toISOString() }
    ];
  }

  async getApiTelemetry() {
    let requestCount = 0;
    let errorCount = 0;
    let p95LatencyMs: number | null = null;
    let p99LatencyMs: number | null = null;
    try {
      const metrics = await metricsRegistry.getMetricsAsJSON();
      const reqMetric = metrics.find((m) => m.name === 'docsearch_http_requests_total');
      if (reqMetric && Array.isArray(reqMetric.values)) {
        for (const v of reqMetric.values) {
          const val = Number(v.value) || 0;
          requestCount += val;
          const sc = Number(v.labels?.['status_code'] || 0);
          if (sc >= 500) errorCount += val;
        }
      }
      const durMetric = metrics.find((m) => m.name === 'docsearch_http_request_duration_seconds');
      if (durMetric && Array.isArray(durMetric.values)) {
        const buckets = new Map<number, number>();
        let total = 0;
        for (const rawVal of durMetric.values) {
          const v = rawVal as unknown as {
            metricName?: string;
            labels?: Record<string, string | number>;
            value: number;
          };
          const leLabel = v.labels?.['le'];
          if (v.metricName === 'docsearch_http_request_duration_seconds_bucket' && leLabel !== undefined && String(leLabel) !== '+Inf') {
            const le = Number(leLabel);
            buckets.set(le, (buckets.get(le) || 0) + Number(v.value || 0));
          } else if (v.metricName === 'docsearch_http_request_duration_seconds_count') {
            total += Number(v.value || 0);
          }
        }
        if (total > 0) {
          const sorted = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
          for (const [le, cum] of sorted) {
            if (p95LatencyMs === null && cum >= total * 0.95) p95LatencyMs = Math.round(le * 1000);
            if (p99LatencyMs === null && cum >= total * 0.99) p99LatencyMs = Math.round(le * 1000);
          }
        }
      }
    } catch (err) {
      logger.warn('Failed to read Prometheus metrics snapshot', { error: String(err) });
    }
    return [
      {
        timestamp: new Date().toISOString(),
        requestCount,
        errorCount,
        p95LatencyMs,
        p99LatencyMs,
        activeConnections: null,
        source: 'PROMETHEUS_IN_PROCESS_REGISTRY'
      }
    ];
  }
}

export const analyticsRepository = new AnalyticsRepository();
