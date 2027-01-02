import { masterCatalogsRoutes } from './routes/company/master-catalogs.routes.js';
import { configStreamRoutes } from './routes/realtime/config-stream.routes.js';
import { partnerFoundationRoutes } from './routes/partner/foundation.routes.js';
import { clinicalWorkflowRoutes } from './routes/partner/clinical-workflow.routes.js';
import { granularSyncRoutes } from './routes/partner/granular-sync.routes.js';
import { labDiagnosticsRoutes } from './routes/partner/lab-diagnostics.routes.js';
import { pharmacyManagementRoutes } from './routes/partner/pharmacy-management.routes.js';
import { pharmacyGallaRoutes } from './routes/partner/pharmacy-galla.routes.js';
import { pcpndtRoutes } from './routes/partner/pcpndt.routes.js';
import { statutoryIntegrationsRoutes } from './routes/partner/statutory-integrations.routes.js';
import { inpatientManagementRoutes } from './routes/partner/inpatient-management.routes.js';
import { emergencyManagementRoutes } from './routes/partner/emergency-management.routes.js';
import { otManagementRoutes } from './routes/partner/ot-management.routes.js';
import { bloodBankManagementRoutes } from './routes/partner/blood-bank-management.routes.js';
import { billingManagementRoutes } from './routes/partner/billing-management.routes.js';
import { ratesAndTermsRoutes } from './routes/partner/rates-and-terms.routes.js';
import { billingWebhookRoutes } from './routes/partner/billing-webhook.routes.js';
import { mrdManagementRoutes } from './routes/partner/mrd-management.routes.js';
import { authRoutes } from './routes/auth.routes.js';
import Fastify, { type FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { registerSecurityPlugins } from './plugins/security.js';
import { authGuardPlugin, authenticate } from './plugins/auth-guard.js';
import { requireActiveCommercialAccess } from './plugins/commercial-guard.js';
import { saveIdempotentResponse, failIdempotentRequest, type InFlightIdempotencyContext } from './plugins/idempotency.js';
import { healthRoutes } from './routes/health.js';
import {
  httpRequestsTotal,
  httpRequestDurationSeconds,
  authRlsFailuresTotal,
  captureSafeException
} from './observability/telemetry.js';
import { executiveRoutes } from './routes/company/executive.routes.js';
import { partnerRoutes } from './routes/company/partner.routes.js';
import { productRoutes } from './routes/company/product.routes.js';
import { subscriptionRoutes } from './routes/company/subscription.routes.js';
import { salesMarketingRoutes } from './routes/company/sales-marketing.routes.js';
import { supportRoutes } from './routes/company/support.routes.js';
import { communicationRoutes } from './routes/company/communication.routes.js';
import { analyticsRoutes } from './routes/company/analytics.routes.js';
import { aiGovernanceRoutes } from './routes/company/ai-governance.routes.js';
import { securityAdminRoutes } from './routes/company/security-admin.routes.js';
import { complianceRoutes } from './routes/company/compliance.routes.js';
import { integrationRoutes } from './routes/company/integration.routes.js';
import { productionCredentialsRoutes } from './routes/company/production-credentials.routes.js';
import { platformEngineeringRoutes } from './routes/company/platform-engineering.routes.js';
import { infrastructureRoutes } from './routes/company/infrastructure.routes.js';
import { companyAdminRoutes } from './routes/company/company-admin.routes.js';
import { founderApprovalRoutes } from './routes/company/founder-approval.routes.js';
import { partnerAccessControlRoutes } from './routes/company/partner-access-control.routes.js';
import { hqCommandCenterRoutes } from './routes/company/hq-command-center.routes.js';
import { godmodeAdminRoutes } from './routes/company/godmode-admin.routes.js';
import { phiWiretapPlugin } from './plugins/phi-wiretap.js';
import { honeytokenTripwirePlugin } from './plugins/honeytoken-tripwire.js';
import { universalMutationAuditPlugin } from './plugins/universal-auditor.js';
import { partnerCommandCenterRoutes } from './routes/partner/command-center.routes.js';
import { radiologyRoutes } from './routes/partner/radiology.routes.js';
import { dietaryRoutes } from './routes/partner/dietary.routes.js';
import { assetBiomedicalRoutes } from './routes/partner/asset-biomedical.routes.js';
import { qualityInfectionRoutes } from './routes/partner/quality-infection.routes.js';
import { procurementRoutes } from './routes/partner/procurement.routes.js';
import { insuranceManagementRoutes } from './routes/partner/insurance-management.routes.js';
import { supplyChainRoutes } from './routes/partner/supply-chain.routes.js';
import { abdmRoutes } from './routes/partner/abdm.routes.js';
import { aiClinicalCopilotRoutes } from './routes/partner/ai-clinical-copilot.routes.js';
import { aiFoundationRoutes } from './routes/partner/ai-foundation.routes.js';
import { aiChatRoutes } from './routes/partner/ai-chat.routes.js';
import { aiVoiceRoutes } from './routes/partner/ai-voice.routes.js';
import { hardwareBridgeRoutes } from './routes/partner/hardware-bridge.routes.js';
import { hardwareBridgeRoutes as hardwareDirectPrintRoutes } from './services/hardware/HardwareBridgeController.js';
import { whatsappEngagementRoutes } from './routes/partner/whatsapp-engagement.routes.js';
import { executiveMisRoutes } from './routes/partner/executive-mis.routes.js';
import { staffAdministrationRoutes } from './routes/partner/staff-administration.routes.js';
import { partnerAccountRoutes } from './routes/partner/account.routes.js';
import { partnerConfigurationRoutes } from './routes/partner/partner-configuration.routes.js';
import { identitySecurityFoundationRoutes } from './routes/security/identity-security-foundation.routes.js';
import { universalWorkflowRoutes } from './routes/partner/universal-workflow.routes.js';
import { patient360ContinuityRoutes } from './routes/partner/patient-360-continuity.routes.js';
import { rosterRoutes } from './routes/partner/roster.routes.js';
import { documentVerificationRoutes } from './routes/compliance/document-verification.routes.js';
import { workflowRoutes } from './routes/workflow.routes.js';
import { businessHistoryRoutes } from './routes/partner/business-history.routes.js';
import { paymentWebhookRoutes } from './routes/webhooks/payment-webhook.routes.js';
import { whatsappWebhookRoutes } from './routes/communication/whatsapp-webhook.routes.js';
import { omnichannelIntegrationsRoutes } from './routes/communication/omnichannel-integrations.routes.js';
import { codeBlueRoutes } from './routes/emergency/code-blue.routes.js';
import { notificationWebhookRoutes } from './routes/webhooks/notification-webhook.routes.js';
import { licenseGovernanceRoutes } from './routes/company/license-governance.routes.js';
import { monetizationEngineRoutes } from './routes/company/monetization-engine.routes.js';
import { microAddonRoutes } from './routes/company/micro-addon.routes.js';
import { tpaFactoringRoutes } from './routes/company/tpa-factoring.routes.js';
import { growthRetentionRoutes } from './routes/company/growth-retention.routes.js';
import { commercialRoutes } from './routes/company/commercial.routes.js';
import { partnerReliabilityRoutes } from './routes/partner/reliability.routes.js';
import { hqReliabilityRoutes } from './routes/company/reliability-hq.routes.js';
import { hqAiIntelligenceRoutes } from './routes/company/ai-intelligence-hq.routes.js';
import { partnerAiIntelligenceRoutes } from './routes/partner/ai-intelligence.routes.js';
import { ewanRoutes } from './routes/ewan.routes.js';
import { publicKioskRoutes } from './routes/partner/public-kiosk.routes.js';
import { patientMobileRoutes } from './routes/patient/patient-mobile.routes.js';
import { publicBookingRoutes } from './routes/public/public-booking.routes.js';
import { catalogSyncRoutes } from './routes/partner/catalog-sync.routes.js';
import { migrationRoutes } from './routes/partner/migration.routes.js';
import { telemedicineSignalingRoutes } from './routes/partner/telemedicine-signaling.routes.js';
import { hospitalEventsRoutes } from './routes/partner/hospital-events.routes.js';
import { offlineSyncRoutes } from './routes/partner/offline-sync.routes.js';
import { aiScribeRoutes } from './routes/partner/ai-scribe.routes.js';
import { nhcxInsuranceRoutes } from './routes/partner/nhcx-insurance.routes.js';
import { genericArbitrageRoutes } from './routes/partner/generic-arbitrage.routes.js';
import { radiologyAiRoutes } from './routes/partner/radiology-ai.routes.js';
import { smartIcuRoutes } from './routes/partner/smart-icu.routes.js';
import { corporateB2bRoutes } from './routes/partner/corporate-b2b.routes.js';
import { bedTurnaroundRoutes } from './routes/partner/bed-turnaround.routes.js';
import { otSafetySentinelRoutes } from './routes/partner/ot-safety-sentinel.routes.js';
import { bedsideConciergeRoutes } from './routes/partner/bedside-concierge.routes.js';
import { pharmacyPosSentinelRoutes } from './routes/partner/pharmacy-pos-sentinel.routes.js';
import { pmjaySchemeRoutes } from './routes/partner/pmjay-scheme.routes.js';
import { bloodBankSentinelRoutes } from './routes/partner/blood-bank-sentinel.routes.js';
import { ewanSuperBrainRoutes } from './routes/partner/ewan-super-brain.routes.js';
import { distributedLockRoutes } from './routes/locks.routes.js';
import { commercialOperationsRoutes } from './routes/partner/commercial-operations.routes.js';
import { workspaceLayoutRoutes } from './routes/partner/workspace-layout.routes.js';
import { bedTelemetryRoutes } from './routes/executive/bed-telemetry.routes.js';
import { revenueComplianceRoutes } from './routes/company/revenue-compliance.routes.js';
import { poMatchingRoutes } from './routes/supply-chain/po-matching.routes.js';
import { clinicalRegistryRoutes } from './routes/compliance/clinical-registry.routes.js';
import { clinicalSentinelRoutes } from './routes/partner/clinical-sentinel.routes.js';
import { antibiogramRoutes } from './routes/partner/antibiogram.routes.js';
import { chronicRefillRoutes } from './routes/patient/chronic-refill.routes.js';
import { doctorReelsRoutes } from './routes/patient/doctor-reels.routes.js';
import { revenueWaterfallRoutes } from './routes/company/revenue-waterfall.routes.js';
import { riskManagementRoutes } from './routes/company/risk-management.routes.js';
import { AppError, createLogger, sanitizeObjectPrototype } from '@docsearch/shared-core';
import { ensureDatabaseReady, setTestDatabase } from '@docsearch/database';

const appLogger = createLogger('api-gateway-app');

export interface BuildAppOptions {
  db?: any;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  if (options.db) {
    const dbToSet = (options.db && typeof options.db === 'object' && 'db' in options.db) ? options.db.db : options.db;
    setTestDatabase(dbToSet);
  } else {
    try {
      await ensureDatabaseReady();
    } catch (err) {
      if (process.env['NODE_ENV'] === 'production') {
        appLogger.error('Database failed to initialize during production boot (fail-closed)', {
          error: err instanceof Error ? err.message : String(err)
        });
        throw err;
      }
      appLogger.warn('Database not ready during non-production app initialization', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const trustProxyEnv = process.env['TRUST_PROXY'];
  const trustProxy: boolean | string | string[] =
    trustProxyEnv === 'false'
      ? false
      : trustProxyEnv === 'true'
      ? true
      : trustProxyEnv && trustProxyEnv.trim().length > 0
      ? trustProxyEnv.split(',').map((s) => s.trim()).filter(Boolean)
      : process.env['NODE_ENV'] === 'production'
      ? ['loopback', 'linklocal', 'uniquelocal']
      : false;

  const app = Fastify({
    logger: false,
    trustProxy,
    bodyLimit: 10485760, // 10MB payload ceiling for letterhead branding assets, stamps, and digital signatures
    genReqId: () => crypto.randomUUID()
  });

  // Fastify 5 validator compiler configuration to eliminate schema compilation warnings
  app.setValidatorCompiler(({ schema }: { schema: any }) => {
    return (data: any) => {
      if (typeof (schema as any)?.safeParse === 'function') {
        const result = (schema as any).safeParse(data);
        if (!result.success) {
          return { error: result.error };
        }
        return { value: result.data };
      }
      return { value: data };
    };
  });

  // Propagate correlation request ID on every response for distributed tracing
  app.addHook('onRequest', async (request, reply) => {
    const incomingId = request.headers['x-request-id'];
    const safeRequestId =
      typeof incomingId === 'string' && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId)
        ? incomingId
        : request.id;
    reply.header('x-request-id', safeRequestId);
  });

  // ⚡ V8 Light-Speed HTTP Conditional ETag Hook (Sub-5ms Responses & Zero Bandwidth Waste)
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.method === 'GET' && reply.statusCode === 200 && typeof payload === 'string') {
      const etag = `W/"${crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16)}"`;
      reply.header('ETag', etag);

      const clientEtag = request.headers['if-none-match'];
      if (clientEtag && clientEtag === etag) {
        reply.status(304);
        return '';
      }
    }
    return payload;
  });

  // 🛡️ Universal Error Payload Normalizer Hook:
  // Harmonizes all error responses (statusCode >= 400) so { success: false, error: { code, message }, message }
  // is universally guaranteed across all legacy and standard routes, eliminating "undefined" in UI toasts.
  app.addHook('onSend', async (_request, reply, payload) => {
    if (reply.statusCode >= 400 && typeof payload === 'string') {
      try {
        const parsed = JSON.parse(payload);
        if (parsed && typeof parsed === 'object') {
          let modified = false;

          // 1. If error is a string (legacy route convention e.g. { success: false, error: "Database unavailable" })
          if (typeof parsed.error === 'string') {
            const errStr = parsed.error;
            const errCode = parsed.errorCode || parsed.code || (reply.statusCode === 404 ? 'NOT_FOUND' : reply.statusCode === 401 ? 'UNAUTHORIZED' : reply.statusCode === 403 ? 'FORBIDDEN' : 'BAD_REQUEST');
            parsed.error = {
              code: errCode,
              message: errStr
            };
            modified = true;
          }

          // 2. Ensure success: false is set
          if (parsed.success === undefined) {
            parsed.success = false;
            modified = true;
          }

          // 3. Ensure top-level message is present matching error.message
          if (!parsed.message && parsed.error && typeof parsed.error.message === 'string') {
            parsed.message = parsed.error.message;
            modified = true;
          }

          // 4. If message is present but no error object
          if (parsed.message && !parsed.error) {
            parsed.error = {
              code: parsed.code || 'BAD_REQUEST',
              message: parsed.message
            };
            modified = true;
          }

          if (modified) {
            return JSON.stringify(parsed);
          }
        }
      } catch {
        // Non-JSON payload, pass through
      }
    }
    return payload;
  });

  // Global Error Handler
  app.setErrorHandler((error: unknown, request, reply) => {
    const requestId = request.id || 'unknown';

    const isAppErr = error instanceof AppError || (error && typeof error === 'object' && ((error as any).name === 'AppError' || (error as any).isOperational));
    if (isAppErr) {
      const appErr = error as AppError;
      return reply.status(appErr.statusCode).send({
        success: false,
        error: {
          code: appErr.code,
          message: appErr.message,
          requestId,
          details: appErr.details
        },
        message: appErr.message
      });
    }

    if (error instanceof SyntaxError || (error && typeof error === 'object' && (error as any).name === 'SyntaxError')) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'Malformed JSON payload syntax',
          requestId
        },
        message: 'Malformed JSON payload syntax'
      });
    }

    const err = error as { statusCode?: number; code?: string; message?: string; details?: unknown[] };

    if (err.statusCode === 429) {
      const retryAfter = reply.getHeader('retry-after');
      return reply.status(429).send({
        success: false,
        statusCode: 429,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Rate limit exceeded',
          requestId,
          details: err.details
        },
        errorCode: 'RATE_LIMIT_EXCEEDED',
        message: 'Rate limit exceeded',
        retryAfter: retryAfter ? Number(retryAfter) : undefined,
        requestId,
        details: err.details
      });
    }

    if (err.statusCode && (err.statusCode < 500 || err.statusCode === 503 || err.statusCode === 502 || err.statusCode === 504)) {
      const msg = err.message || 'Request failed';
      const code = err.code || (err.statusCode === 503 ? 'SERVICE_UNAVAILABLE' : 'BAD_REQUEST');
      return reply.status(err.statusCode).send({
        success: false,
        error: {
          code,
          message: msg,
          requestId,
          details: err.details
        },
        message: msg
      });
    }

    // Sanitize 500 internal errors (Zero internal leakage in production, structured logging without secrets)
    appLogger.error('Unhandled API Gateway 500 error', {
      requestId,
      method: request.method,
      path: request.url.split('?')[0],
      errorCode: (error as any)?.code,
      errorName: error instanceof Error ? error.name : typeof error,
      message: error instanceof Error ? error.message : String(error)
    });
    const isProd = process.env['NODE_ENV'] === 'production';
    const serverErrMsg = isProd ? 'An internal server error occurred' : ((error as any)?.message || 'An internal server error occurred');
    return reply.status(500).send({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: serverErrMsg,
        requestId
      },
      message: serverErrMsg
    });
  });

  // 1. Register Core Security (Helmet, CORS, Rate Limit)
  await registerSecurityPlugins(app);

  // 🛡️ Global Security Pre-Validation Hook: Prototype Pollution & XSS Neutralizer (body, query, params)
  app.addHook('preValidation', async (request) => {
    if (request.body && typeof request.body === 'object') {
      request.body = sanitizeObjectPrototype(request.body);
    }
    if (request.query && typeof request.query === 'object') {
      request.query = sanitizeObjectPrototype(request.query);
    }
    if (request.params && typeof request.params === 'object') {
      request.params = sanitizeObjectPrototype(request.params);
    }
  });

  // Preserve raw request body for webhook cryptographic signature verification (HMAC-SHA256 / SHA-512)
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    try {
      const raw = (body as Buffer).toString('utf8');
      const json = raw ? JSON.parse(raw) : {};
      (req as any).rawBody = raw;
      done(null, json);
    } catch (err: any) {
      done(err, undefined);
    }
  });

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
    try {
      const parsed = Object.fromEntries(new URLSearchParams(body as string));
      (req as any).rawBody = body;
      done(null, parsed);
    } catch (err: any) {
      done(err, undefined);
    }
  });

  // Global Idempotency onSend Hook: Caches successful responses under tenant-isolated PostgreSQL store
  app.addHook('onSend', async (request, reply, payload: unknown) => {
    const ctx = (request as any).idempotencyContext as InFlightIdempotencyContext | undefined;
    if (!ctx || reply.getHeader('x-cache') === 'IDEMPOTENT_HIT') return payload;

    if (reply.statusCode >= 200 && reply.statusCode < 400 && typeof payload === 'string') {
      const ctHeader = reply.getHeader('content-type');
      await saveIdempotentResponse(ctx.tenantId, ctx.key, {
        statusCode: reply.statusCode,
        payload,
        contentType: typeof ctHeader === 'string' ? ctHeader : undefined,
        requestHash: ctx.requestHash
      });
    }

    return payload;
  });

  // Idempotency onError Hook: Cleans up in-flight lease if request crashes with unhandled error
  app.addHook('onError', async (request, reply, error) => {
    const ctx = (request as any).idempotencyContext as InFlightIdempotencyContext | undefined;
    if (ctx) {
      await failIdempotentRequest(ctx.tenantId, ctx.key);
    }
    if ((reply.statusCode || 500) >= 500) {
      captureSafeException(error, { method: request.method, route: request.routeOptions?.url || request.url });
    }
  });

  // Prometheus HTTP Latency / Error / Auth-RLS Metrics Hooks (Zero-PHI Labels)
  app.addHook('onRequest', async (request) => {
    (request as any)._obsStartNs = process.hrtime.bigint();
  });

  app.addHook('onResponse', async (request, reply) => {
    const startNs = (request as any)._obsStartNs as bigint | undefined;
    const route = request.routeOptions?.url || 'unmatched';
    const statusCode = String(reply.statusCode || 200);
    httpRequestsTotal.inc({ method: request.method, route, status_code: statusCode });
    if (startNs) {
      const elapsedSec = Number(process.hrtime.bigint() - startNs) / 1e9;
      httpRequestDurationSeconds.observe({ method: request.method, route, status_code: statusCode }, elapsedSec);
    }
    if (reply.statusCode === 401 || reply.statusCode === 403) {
      authRlsFailuresTotal.inc({ type: `http_${reply.statusCode}` });
    }
  });

  // 2. Register Auth Guard Plugin (JWT verification & session context)
  await app.register(authGuardPlugin);

  // Enforce Commercial Subscription & License verification on all authenticated partner routes
  // Partner profile & account plan overview remain accessible under all license states so partners can view/update KYC & renew plans
  app.addHook('onRoute', (routeOptions) => {
    const isGetMethod =
      routeOptions.method === 'GET' ||
      (Array.isArray(routeOptions.method) && routeOptions.method.includes('GET'));
    const isReadOnlyConfigDiagnostic =
      isGetMethod &&
      (routeOptions.url === '/api/v1/partner/configuration' ||
        routeOptions.url === '/api/v1/partner/configuration/validation');

    if (
      !routeOptions.url ||
      !routeOptions.url.startsWith('/api/v1/partner/') ||
      routeOptions.url.startsWith('/api/v1/partner/account/') ||
      routeOptions.url === '/api/v1/partner/profile' ||
      routeOptions.url.startsWith('/api/v1/partner/ewan') ||
      routeOptions.url.startsWith('/api/v1/partner/ai/trainer') ||
      isReadOnlyConfigDiagnostic
    ) {
      return;
    }

    let preHandlers: any[] = [];
    if (Array.isArray(routeOptions.preHandler)) {
      preHandlers = routeOptions.preHandler;
    } else if (typeof routeOptions.preHandler === 'function') {
      preHandlers = [routeOptions.preHandler];
    } else {
      return;
    }

    // Apply commercial access guard to all authenticated / role-gated / permission-gated partner routes
    const authIdx = preHandlers.findIndex(
      (fn) => fn === authenticate || Boolean((fn as any)?._docsearchAuthGuarded)
    );
    if (authIdx === -1) {
      return;
    }

    // Prevent duplicate commercial guards and insert immediately after authenticate (or before role/permission guards when authenticate comes from a plugin addHook)
    const hasCommercial = preHandlers.some(
      (fn) => fn === requireActiveCommercialAccess || fn?.name === 'requireActiveCommercialAccess'
    );
    if (!hasCommercial) {
      const insertIdx = preHandlers[authIdx] === authenticate ? authIdx + 1 : authIdx;
      preHandlers.splice(insertIdx, 0, requireActiveCommercialAccess);
      routeOptions.preHandler = preHandlers;
    }
  });

  // 3. Register Health & Readiness Routes
  await app.register(healthRoutes);
  await app.register(phiWiretapPlugin);
  await app.register(honeytokenTripwirePlugin);
  await app.register(universalMutationAuditPlugin);
  await app.register(authRoutes);
  await app.register(distributedLockRoutes);

  // 4. Register All 15 Wave 3 Company Platform Domain Routes
  await app.register(executiveRoutes);
  await app.register(partnerRoutes);
  await app.register(partnerFoundationRoutes);
  await app.register(clinicalWorkflowRoutes);
  await app.register(granularSyncRoutes);
  await app.register(labDiagnosticsRoutes);
  await app.register(pharmacyManagementRoutes);
  await app.register(pharmacyGallaRoutes);
  await app.register(pcpndtRoutes);
  await app.register(statutoryIntegrationsRoutes);
  await app.register(inpatientManagementRoutes);
  await app.register(emergencyManagementRoutes);
  await app.register(otManagementRoutes);
  await app.register(bloodBankManagementRoutes);
  await app.register(billingManagementRoutes);
  await app.register(ratesAndTermsRoutes);
  await app.register(billingWebhookRoutes);
  await app.register(paymentWebhookRoutes);
  await app.register(whatsappWebhookRoutes);
  await app.register(omnichannelIntegrationsRoutes);
  await app.register(codeBlueRoutes);
  await app.register(notificationWebhookRoutes);
  await app.register(mrdManagementRoutes);
  await app.register(masterCatalogsRoutes);
  await app.register(configStreamRoutes);
  await app.register(productRoutes);
  await app.register(subscriptionRoutes);
  await app.register(commercialRoutes);
  await app.register(salesMarketingRoutes);
  await app.register(supportRoutes);
  await app.register(communicationRoutes);
  await app.register(analyticsRoutes);
  await app.register(aiGovernanceRoutes);
  await app.register(securityAdminRoutes);
  await app.register(complianceRoutes);
  await app.register(integrationRoutes);
  await app.register(productionCredentialsRoutes);
  await app.register(platformEngineeringRoutes);
  await app.register(infrastructureRoutes);
  await app.register(companyAdminRoutes);
  await app.register(founderApprovalRoutes);
  await app.register(partnerAccessControlRoutes);
  await app.register(licenseGovernanceRoutes);
  await app.register(monetizationEngineRoutes);
  await app.register(microAddonRoutes);
  await app.register(tpaFactoringRoutes);
  await app.register(growthRetentionRoutes);
  await app.register(hqCommandCenterRoutes);
  await app.register(godmodeAdminRoutes);
  await app.register(hqReliabilityRoutes);
  await app.register(hqAiIntelligenceRoutes);
  await app.register(bedTelemetryRoutes);
  await app.register(revenueComplianceRoutes);
  await app.register(poMatchingRoutes);
  await app.register(clinicalRegistryRoutes);

  // 5. Register Partner Platform Domain Routes (Radiology 2.17 & Dietary 2.18)
  await app.register(partnerCommandCenterRoutes);
  await app.register(partnerReliabilityRoutes);
  await app.register(partnerAiIntelligenceRoutes);
  await app.register(ewanRoutes);
  await app.register(radiologyRoutes);
  await app.register(dietaryRoutes);
  await app.register(assetBiomedicalRoutes);
  await app.register(qualityInfectionRoutes);
  await app.register(procurementRoutes);
  await app.register(insuranceManagementRoutes);
  await app.register(supplyChainRoutes);
  await app.register(commercialOperationsRoutes);
  await app.register(abdmRoutes);
  await app.register(aiClinicalCopilotRoutes);
  await app.register(aiFoundationRoutes);
  await app.register(aiChatRoutes);
  await app.register(aiVoiceRoutes);
  await app.register(hardwareBridgeRoutes);
  await app.register(hardwareDirectPrintRoutes);
  await app.register(whatsappEngagementRoutes);
    await app.register(executiveMisRoutes);
  await app.register(staffAdministrationRoutes);
  await app.register(partnerAccountRoutes);
  await app.register(partnerConfigurationRoutes);
  await app.register(identitySecurityFoundationRoutes);
  await app.register(universalWorkflowRoutes);
  await app.register(patient360ContinuityRoutes);
  await app.register(rosterRoutes);
  await app.register(documentVerificationRoutes, { prefix: '/api/v1/compliance/documents' });
  await app.register(workflowRoutes, { prefix: '/api/v1/workflow' });
  await app.register(businessHistoryRoutes);
  await app.register(publicKioskRoutes);
  await app.register(patientMobileRoutes);
  await app.register(publicBookingRoutes);
  await app.register(catalogSyncRoutes);
  await app.register(migrationRoutes);
  await app.register(telemedicineSignalingRoutes);
  await app.register(hospitalEventsRoutes);
  await app.register(offlineSyncRoutes);
  await app.register(aiScribeRoutes);
  await app.register(nhcxInsuranceRoutes);
  await app.register(genericArbitrageRoutes);
  await app.register(radiologyAiRoutes);
  await app.register(smartIcuRoutes);
  await app.register(corporateB2bRoutes);
  await app.register(bedTurnaroundRoutes);
  await app.register(otSafetySentinelRoutes);
  await app.register(bedsideConciergeRoutes);
  await app.register(pharmacyPosSentinelRoutes);
  await app.register(pmjaySchemeRoutes);
  await app.register(bloodBankSentinelRoutes);
  await app.register(ewanSuperBrainRoutes);
  await app.register(workspaceLayoutRoutes);
  await app.register(clinicalSentinelRoutes);
  await app.register(antibiogramRoutes);
  await app.register(chronicRefillRoutes);
  await app.register(doctorReelsRoutes);
  await app.register(revenueWaterfallRoutes);
  await app.register(riskManagementRoutes);

  // Block any direct guessed physical storage URL access (/storage/*)
  app.get('/storage/*', async (_request, reply) => {
    return reply.status(403).send({
      error: {
        code: 'FORBIDDEN',
        message: 'Direct storage URL access is forbidden. Use authenticated /api/v1/compliance/documents/:id/download.'
      }
    });
  });

  return app;
}
