# DOC SEARCH — Security Baseline Audit (Phase 0 & Phase 1)

**Project:** DOC SEARCH (`docsearch-monorepo` / Healthcare SaaS ERP, Clinical HMS, Pathology LIMS, Pharmacy POS & Patient App)
**Baseline Audit Date:** 2026-12-19
**Audit Basis:** Direct inspection of source code (2,055 tracked files under `apps/*/src/*` and `packages/*/src/*`), PostgreSQL 18.4 catalogs, Docker/NGINX/Kubernetes/Terraform configurations, and existing security tests.

---

## 1. Phase 0 — System Architecture & Attack-Surface Inventory

| Layer / Surface | Technology & Entry Points | Auth / Storage / Integration Profile |
|---|---|---|
| **Backend API Gateway** | Node.js v24.22, Fastify 5.12.8, TypeScript, Drizzle ORM 0.38.4 (`apps/api-gateway`, 112 route modules, 1,616 HTTP endpoints) | Stateless HS256 JWT (`@docsearch/auth`), `scrypt` password hashing, `PostgresSessionStore`, `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, global XSS/prototype-pollution `preValidation` hook |
| **Web Portals (4 Apps)** | React + Vite 6.4.3 (`partner-platform`, `company-platform`, `patient-app`, `landing-page`) | Bearer JWT stored in `localStorage`/`sessionStorage`; print preview windows & barcode/QR SVGs |
| **Mobile Wrappers** | Capacitor (`apps/partner-platform`, `apps/patient-app` Android/iOS) | Release `network_security_config.xml` + Android manifest hardened (`allowBackup="false"`) |
| **Primary Database** | PostgreSQL 18.4 (`packages/database`) | Role `docsearch_app` (`rolsuper=false`, `rolbypassrls=false`), 7 schemas, 586 tables, 449 tables with `FORCE ROW LEVEL SECURITY`, HMAC-signed `withSecurityContext` |
| **File & Compliance Storage** | `DocumentVerificationRepository.ts`, `CloudStorageService.ts` | Base64 uploads saved under disk storage root with SHA-256 checksum & `download` stream |
| **External Integrations & Webhooks** | Razorpay, PayU, UPI Soundbox, Meta WhatsApp Cloud API, Telegram Bot, Notification DLRs (Twilio/Gupshup/MSG91), ABDM NHA, Hardware Bridge (`18080`), PACS (`8042`) | Mix of HMAC-SHA256 / PayU SHA-512 / shared secrets / outbound `fetch()` calls |
| **Deployment / CI/CD** | `docker-compose*.yml`, `docker/nginx/*`, `docker/Dockerfile.*`, `k8s/*`, `infra/*.tf`, `.github/workflows/*.yml` | Multi-stage Dockerfiles (`docsearch`/`node` non-root on API gateway; root nginx on web container), TLS ingress NGINX, GitHub Actions Gitleaks + `pnpm audit` |

---

## 2. Phase 1 — 20-Point Security Control Baseline Snapshot

| # | Security Control | Observed Baseline Implementation | Initial Rating |
|---|---|---|---|
| **1** | **SQL Injection & Input Validation** | Drizzle ORM parameterized queries; `0` `sql.raw(` occurrences across 2,055 files; global `preValidation` sanitization; `104` explicit Zod route schemas | **PARTIAL** |
| **2** | **XSS & Content Security Policy** | React JSX escaping; `escapeHtml` in staff print modals & welcome PDF; Helmet CSP in prod API; `default.conf` allows `script-src 'unsafe-inline'` and welcome PDF has inline `onclick="window.print()"`; ingress NGINX omits CSP | **PARTIAL** |
| **3** | **CSRF Protection** | Primary API calls use explicit `Authorization: Bearer` headers; however `extractAuthTokenFromRequest` also accepts session cookies without CSRF token or `Origin` check | **PARTIAL** |
| **4** | **File Upload Security** | MIME allowlist, base64 integrity, filename regex strip, `maxFileSizeBytes`, `path.sep` traversal check exist in `DocumentVerificationRepository.ts`; missing binary magic-byte header verification & extension allowlist parity (and `send-parchi` base64 PDF lacks size/`%PDF-` check) | **PARTIAL** |
| **5** | **SSRF Protection** | `integration.routes.ts` (`webhooks/dispatch-test`) & `hardware-bridge.routes.ts` (`printer/test-receipt`) pass user-supplied `targetUrl` / `agentUrl` to `fetch()` with no private/loopback/link-local/IMDS IP blocking or redirect blocking | **FAIL** |
| **6** | **Authentication, BOLA & IDOR** | Global `authenticate`, `enforceTenantScope`, patient OTP `selectedPatientId` IDOR block, `PATIENT` role claim enforcement | **PASS** |
| **7** | **Rate Limiting** | `@fastify/rate-limit` (100 unauth/min, 10,000 auth/min), strict `/auth/*` limits, persistent OTP guard, `trustProxy` enabled; falls back to single-node memory without `REDIS_URL` | **PARTIAL** |
| **8** | **Password Hashing** | Node.js `scrypt` (`N=16384,r=8,p=1`), unique 16-byte salts, constant-time `timingSafeEqual`, progressive DB lockout; `/change-password` & `/self-register` lack minimum complexity enforcement & reset token persistence uses catch-swallowed upsert | **PARTIAL** |
| **9** | **MFA Authentication** | `godmode-admin.routes.ts` `/vault/authorize` sets `founder_master_key_used = true, totp_verified = true` unconditionally without validating `founderMasterKey`, `totpCode`, or expiry; no standard login TOTP/WebAuthn MFA flow | **FAIL** |
| **10** | **Server-Side Permissions** | RBAC + ABAC temporal bounds + Maker-Checker + SoD enforced server-side; minor gaps: `self-register` appends `HOSPITAL_ADMIN`, `/api/v1/health/detailed` unauthenticated in all envs | **PARTIAL** |
| **11** | **Database Row-Level Security** | `docsearch_app` non-superuser, `NOBYPASSRLS`, 449/449 tables with `FORCE ROW LEVEL SECURITY`, HMAC context verification, `pg-mem` blocked in prod | **PASS** |
| **12** | **Secrets & JWT Security** | HS256-only verification, `exp`/`iss`/`aud`, refresh rotation + reuse family revocation, startup secret validation; one manual HMAC JWT in `godmode-admin` (`impersonate/start`) | **PASS** |
| **13** | **Server-Side API Keys** | Zero server API keys in frontend Vite bundles; `production-credentials.routes.ts` masks secrets on GET and gates mutations to admins | **PASS** |
| **14** | **Authentication Token Storage** | Frontend stores JWTs (`docsearch_auth_token`, `docsearch_company_token`, `docsearch_sso_master_token`) in `localStorage`/`sessionStorage` rather than `HttpOnly` cookies | **FAIL** |
| **15** | **Default Credentials** | Hardcoded webhook/secret defaults remain in `WhatsAppCloudApiService.ts` (`'whatsapp-cloud-secret-2026'`, `'docsearch-whatsapp-verify-prod-2026'`) & `integration.routes.ts` (`'docsearch_live_hmac_secret_2026'`), and `CreateStaffDialog.tsx` pre-fills `useState('123456')` | **FAIL** |
| **16** | **Configuration Hygiene & CORS** | Strict Fastify origin allowlist, API Helmet headers, `Cache-Control: no-store`; `nginx-production-ingress.conf` sets `X-XSS-Protection: "1; mode=block"` (deprecated) and lacks CSP; `default.conf` allows broad `connect-src http: https:` | **PARTIAL** |
| **17** | **Webhook Security** | Razorpay, PayU, WhatsApp Engagement, Soundbox, Telegram, Notifications, ABDM verified; **gap**: `WhatsAppCloudApiService.ts` uses `===`, hardcoded secret, and `NODE_ENV==='test'` bypass; webhooks lack replay/timestamp freshness guards | **FAIL** |
| **18** | **Source Maps & Build Security** | `0` `.map` files in Vite bundles; NGINX blocks `*.map`; `tsconfig.base.json` emits `.js.map` in backend `dist/`; `/api/v1/health/detailed` unauthenticated | **PARTIAL** |
| **19** | **Secure Logging** | `audit_events` hash chain, Aadhaar/ABHA masking, no plaintext passwords in auth logs; `whatsapp-webhook.routes.ts` & `WhatsAppCloudApiService.ts` log raw patient phone numbers/names & inbound text | **PARTIAL** |
| **20** | **Dependency & Supply Chain** | Lockfile intact, CI audit workflow present; `drizzle-orm@0.38.4` (`GHSA-gpj5-g38j-94v9`, mitigated) & `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`, mitigated) remain in prod graph | **PARTIAL** |
