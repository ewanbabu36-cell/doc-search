import type { FastifyInstance, FastifyRequest } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { Redis } from 'ioredis';
import { verifyJwt, type VerifiedTokenClaims } from '@docsearch/auth';
import { createLogger } from '@docsearch/shared-core';
import { env } from '../config/env.js';

const logger = createLogger('security-plugins');

function isWebhookRoute(url: string): boolean {
  return (
    url.startsWith('/api/v1/partner/billing/webhooks') ||
    url.startsWith('/api/v1/webhooks/')
  );
}

interface RateLimitPrincipal {
  tenantId: string;
  userId: string;
}

const verifiedRateLimitPrincipals = new WeakMap<FastifyRequest, RateLimitPrincipal | null>();

function resolveVerifiedRateLimitPrincipal(
  request: FastifyRequest
): RateLimitPrincipal | null {
  const cached = verifiedRateLimitPrincipals.get(request);
  if (cached !== undefined) return cached;

  if (request.session?.userId && request.session?.tenantId) {
    const res: RateLimitPrincipal = { tenantId: request.session.tenantId, userId: request.session.userId };
    verifiedRateLimitPrincipals.set(request, res);
    return res;
  }

  const rawAuth = request.headers.authorization;
  if (typeof rawAuth === 'string' && rawAuth.startsWith('Bearer ')) {
    const token = rawAuth.slice(7).trim();
    if (token) {
      try {
        const claims = verifyJwt<VerifiedTokenClaims>(token, {
          secret: process.env['JWT_SECRET'] || env.JWT_SECRET,
          expectedIssuer: env.JWT_ISSUER,
          expectedAudience: env.JWT_AUDIENCE
        }) as VerifiedTokenClaims & { userId?: string };
        const userId = claims.sub || claims.userId;
        const tenantId = claims.tenantId;
        if (userId && tenantId) {
          const res: RateLimitPrincipal = { tenantId: String(tenantId), userId: String(userId) };
          verifiedRateLimitPrincipals.set(request, res);
          return res;
        }
      } catch {
        // Invalid or forged token: fall back to strict IP throttling
      }
    }
  }

  verifiedRateLimitPrincipals.set(request, null);
  return null;
}

export async function registerSecurityPlugins(app: FastifyInstance): Promise<void> {
  // 1. Security Headers via Helmet
  await app.register(helmet, {
    contentSecurityPolicy: env.NODE_ENV === 'production' ? {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"]
      }
    } : false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    xContentTypeOptions: true,
    xDnsPrefetchControl: { allow: false },
    xPermittedCrossDomainPolicies: { permittedPolicies: 'none' },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
    hidePoweredBy: true
  });

  // Additional enterprise response hardening headers & PHI no-store policy
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');
    if (
      request.url.startsWith('/api/v1/auth/') ||
      request.url.startsWith('/api/v1/company/') ||
      request.url.startsWith('/api/v1/hq/') ||
      request.url.startsWith('/api/v1/partner/') ||
      request.url.startsWith('/api/v1/patient/')
    ) {
      reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      reply.header('Pragma', 'no-cache');
    }
    return payload;
  });

  // 2. Production & Development CORS Configuration
  const isWildcard = env.CORS_ORIGIN === '*' || !env.CORS_ORIGIN;
  if (isWildcard && env.NODE_ENV === 'production') {
    throw new Error('FATAL: Wildcard CORS_ORIGIN (*) is strictly forbidden in production.');
  }
  const configuredOrigins = env.CORS_ORIGIN && !isWildcard ? env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean) : [];

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow requests with no origin (mobile applications, healthcheck, server-to-server)
      if (!origin) {
        return cb(null, true);
      }
      if (isWildcard && env.NODE_ENV !== 'production') {
        return cb(null, true);
      }
      if (configuredOrigins.includes(origin)) {
        return cb(null, true);
      }
      // Allow local development, 127.0.0.1, IPv6 [::1], and private LAN subnets (mobile/tablet testing) in non-production
      if (env.NODE_ENV !== 'production' || process.env['ALLOW_LOCALHOST_CORS_IN_PROD'] === 'true') {
        const isLocalOrLan =
          origin.startsWith('http://localhost:') ||
          origin.startsWith('https://localhost:') ||
          origin.startsWith('http://127.0.0.1:') ||
          origin.startsWith('https://127.0.0.1:') ||
          origin.startsWith('http://[::1]:') ||
          origin.startsWith('https://[::1]:') ||
          /^https?:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(origin) ||
          /^https?:\/\/192\.168\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(origin) ||
          /^https?:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}(:\d+)?$/.test(origin);

        if (isLocalOrLan) {
          return cb(null, true);
        }
      }

      // In production, allow trusted domain patterns (Strict HTTPS apex and subdomains only)
      if (origin === 'https://docsearch.health' || /^https:\/\/[a-zA-Z0-9-]+\.docsearch\.health$/.test(origin)) {
        return cb(null, true);
      }
      return cb(Object.assign(new Error('CORS origin denied'), { statusCode: 403 }), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-request-id',
      'x-tenant-id',
      'x-branch-id',
      'x-correlation-id',
      'x-idempotency-key',
      'x-csrf-token',
      'x-razorpay-signature',
      'x-razorpay-event-id'
    ]
  });

  // 3. Hospital NAT-Safe Distributed Rate Limiting
  // - When REDIS_URL is set: backed by Redis (`docsearch:rl:`) for cluster-wide & multi-replica enforcement.
  // - skipOnError: true prevents transient Redis blips from taking down emergency clinical workflows.
  // - Authenticated clinical staff are keyed by tenantId:userId (10,000 req/min quota).
  // - Signed provider webhooks get a dedicated burst quota (600 req/min/IP) instead of unlimited exemption.
  // - Unauthenticated public traffic is keyed by IP (RATE_LIMIT_MAX, default 100 req/min).
  const redisUrl = process.env['REDIS_URL'] || env.REDIS_URL;
  let rateLimitRedis: Redis | undefined;
  if (redisUrl) {
    try {
      rateLimitRedis = new Redis(redisUrl, {
        connectTimeout: 2000,
        commandTimeout: 1000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: true,
        retryStrategy: (times) => Math.min(times * 250, 5000)
      });
      rateLimitRedis.on('error', (err) => {
        logger.warn('Redis rate-limit store error; failing open to protect availability', { error: err.message });
      });
      rateLimitRedis.connect().catch((err) => {
        logger.warn('Redis rate-limit initial connection failed; retry scheduled', { error: err.message });
      });
      app.addHook('onClose', async () => {
        if (rateLimitRedis) {
          try {
            await rateLimitRedis.quit();
          } catch {
            rateLimitRedis.disconnect();
          }
        }
      });
      logger.info('Distributed Redis rate-limit store enabled');
    } catch (err) {
      logger.warn('Unable to initialize Redis rate-limit client; falling back to local memory store', {
        error: err instanceof Error ? err.message : String(err)
      });
      rateLimitRedis = undefined;
    }
  }

  await app.register(rateLimit, {
    ...(rateLimitRedis ? { redis: rateLimitRedis, nameSpace: 'docsearch:rl:', skipOnError: true } : {}),
    timeWindow: env.RATE_LIMIT_TIME_WINDOW || 60000,
    allowList: (request) =>
      request.url === '/health' ||
      request.url === '/healthz' ||
      request.url === '/ready' ||
      request.url === '/readyz' ||
      request.url === '/api/readyz' ||
      request.url === '/api/v1/readyz' ||
      request.url.startsWith('/api/v1/readyz') ||
      request.url === '/api/v1/health' ||
      request.url.startsWith('/api/v1/health') ||
      request.url.startsWith('/api/v1/auth/launch-offer') ||
      request.url.startsWith('/api/v1/auth/registration-form-config'),
    keyGenerator: (request) => {
      // 1. Dedicated bucket for signed external provider webhooks
      if (isWebhookRoute(request.url)) {
        return `webhook:${request.ip}`;
      }
      // 2. Only cryptographically verified sessions/JWTs receive user/tenant rate limit keys
      const verified = resolveVerifiedRateLimitPrincipal(request);
      if (verified) {
        return `auth:${verified.tenantId}:${verified.userId}`;
      }
      // 3. Strict fallback to client IP for all unauthenticated or unverified traffic
      return `ip:${request.ip}`;
    },
    max: (request) => {
      if (isWebhookRoute(request.url)) {
        return env.WEBHOOK_RATE_LIMIT_MAX || 600;
      }
      // 🛡️ High throughput quota strictly reserved for cryptographically verified users
      if (resolveVerifiedRateLimitPrincipal(request)) {
        return 10000;
      }
      // Strict anti-abuse / anti-spray quota for unauthenticated public traffic
      return env.RATE_LIMIT_MAX || 100;
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true
    },
    errorResponseBuilder: (request, context) => {
      const retryAfterSeconds = Math.max(1, Math.ceil(context.ttl / 1000));
      return {
        statusCode: 429,
        error: 'Too Many Requests',
        errorCode: 'RATE_LIMIT_EXCEEDED',
        message: 'Rate limit exceeded',
        retryAfter: retryAfterSeconds,
        requestId: request.id || 'unknown',
        details: [
          {
            message: `Rate limit exceeded. Retry in ${retryAfterSeconds} seconds.`,
            after: context.after,
            max: context.max
          }
        ]
      };
    }
  });
}
