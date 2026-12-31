# DOC SEARCH — API Security Audit

## 1. Endpoint Surface & Transport Controls

- **Total Backend Route Modules:** `112` TypeScript route files under `apps/api-gateway/src/routes/`
- **Total HTTP Endpoints Discovered:** `1,616` (`GET`: 755, `POST`: 711, `PATCH`: 97, `PUT`: 29, `DELETE`: 24)
- **Fastify Edge Protections ([app.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/app.ts), [security.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/plugins/security.ts)):**
  - `bodyLimit: 10 * 1024 * 1024` (10 MB cap)
  - Strict CORS origin allowlist callback — verified live on `http://127.0.0.1:4000/health` and `OPTIONS /api/v1/auth/login` with disallowed `Origin: https://evil-attacker.invalid`, which returned active rejection (`CORS origin denied`) without emitting `Access-Control-Allow-Origin`.
  - `@fastify/rate-limit` global + stricter auth endpoint limits, paired with `trustProxy` (`['loopback', 'linklocal', 'uniquelocal']` default in production, configurable via `TRUST_PROXY`) so `request.ip` resolves accurately behind NGINX.
  - Global `preValidation` prototype-pollution and XSS sanitization hooks across params, query, and body (bypassing raw multipart streams & binary uploads safely).

---

## 2. Live HTTP Security Headers Verified (`http://127.0.0.1:4000`)

Observed directly via `Invoke-WebRequest` against live `API Gateway:4000`:

| Security Header | Observed Live Value | Assessment |
|---|---|---|
| `X-Frame-Options` | `DENY` | Clickjacking protection active |
| `X-Content-Type-Options` | `nosniff` | MIME-sniffing blocked |
| `Cross-Origin-Opener-Policy` | `same-origin` | Process isolation active |
| `Cross-Origin-Resource-Policy` | `same-origin` | Cross-origin resource read protection |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Referrer leakage minimized |
| `permissions-policy` | `camera=(), microphone=(self), geolocation=(), payment=()` | Sensitive browser APIs restricted |
| `Origin-Agent-Cluster` | `?1` | Origin-keyed agent cluster enabled |
| `X-DNS-Prefetch-Control` | `off` | Prefetch leakage disabled |
| `X-Download-Options` | `noopen` | IE/legacy attachment execution disabled |
| `X-Permitted-Cross-Domain-Policies` | `none` | Flash/PDF policy files denied |

---

## 3. Webhook & Integration Endpoint Hardening

All third-party callback and webhook endpoints were audited and hardened to fail closed:

| Endpoint | Security Control Enforced |
|---|---|
| `POST /api/v1/partner/whatsapp/webhook` | Removed hardcoded secret fallback; mandatory `x-hub-signature-256` HMAC SHA-256 verification against `request.rawBody` (`401` on invalid/missing, `503` if unset in production). |
| `GET /api/v1/partner/whatsapp/webhook` | Timing-safe `hub.verify_token` comparison; hardcoded default verify tokens rejected in production. |
| `POST /api/v1/partner/billing/soundbox-webhook` | Bypasses interactive user-session TPA middleware only for this route, requiring either timing-safe `UPI_SOUNDBOX_WEBHOOK_SECRET` header (`x-soundbox-secret`/`x-soundbox-signature`/`x-api-key`) OR `[authenticate, requireRoles('SUPER_ADMIN','COMPANY_ADMIN','HOSPITAL_ADMIN','CLINIC_ADMIN','BILLING_EXECUTIVE','CASHIER_BILLING_OFFICER','CASHIER','RECEPTIONIST')]`. |
| `POST /api/v1/integrations/telegram/webhook` | Timing-safe `x-telegram-bot-api-secret-token` SHA-256 validation (`401`); fails closed (`503`) if `TELEGRAM_WEBHOOK_SECRET` unset in production. |
| `POST /api/v1/webhooks/notifications/:provider` | Validates `x-webhook-secret`/`x-notification-secret` or HMAC `x-webhook-signature` (`NOTIFICATION_WEBHOOK_SECRET`, `503` in prod if unset); PII payload stripped from info logs. |
| `POST /api/v1/notifications/dispatch` | Enforces `[authenticate, requireRoles(...NOTIFICATION_DISPATCH_ROLES)]` (`401` unauth, `403` non-staff/patient). |
| `POST /api/v1/abdm/callback/v0.5/*` | Enforces timing-safe `ABDM_CALLBACK_SECRET` secret or HMAC SHA-256 signature verification (`401` invalid, `503` if unset in prod). |
| `GET /api/v1/partner/lab/verify-report/:token` | Protected by `PATHOLOGY_LIMS` commercial/auth guard (`401` unauth) and queries PostgreSQL `investigation_reports`/`investigation_orders` returning `404` (`isAuthentic: false`) for forged tokens instead of mocked `isAuthentic: true`. |

---

## 4. Schema Validation, Idempotency & Remaining Hardening Backlog

- **Idempotency Isolation:** `P0-001` tests confirm idempotency keys are strictly scoped by `{tenantId, userId, method, url}` — unauthenticated callers (`401`) and cross-tenant/cross-user callers never receive another user's cached response.
- **Identified Gaps Tracked for Ongoing Engineering:**
  1. **Route-Level Zod Coverage (`104 / 1,616` explicit Zod route schemas):** While global `preValidation` sanitizes XSS and prototype pollution across all endpoints and core patient/billing/lab routes validate with Zod, adding strict Zod schemas (`additionalProperties: false` / `.strict()`) across the remaining ~93.6% of routes will eliminate ad-hoc `request.body || {}` casts.
  2. **API Swagger Exposure:** `@fastify/swagger` registration is currently `false` (API contracts documented in `docs/API_ARCHITECTURE.md`), avoiding accidental public schema disclosure while still allowing future gated OpenAPI generation.
  3. **Explicit GET Pagination (`58` routes):** High-volume list endpoints should enforce uniform `limit` caps (e.g., max `100` rows per page) globally.
