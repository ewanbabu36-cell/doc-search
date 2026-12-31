# DOC SEARCH — Final Production Readiness Audit & Remediation List

**Audit Date:** 2027-01-01  
**Branch:** `audit/master-forensic-remediation`  
**Operating Mode:** **100% Free & Subscription-Less Mode** (`FREE_PLATFORM_MODE=true` + HQ `globalFreeModeEnabled`) — zero SaaS subscription paywalls, expiry lockouts, or seat caps for verified partners; KYC, RBAC/SoD, MFA, HMAC RLS, kill-switches, and hospital-to-patient billing remain strictly active.  
**Verdict:** **`CONDITIONAL GO`** *(Codebase, security, builds, Docker/K8s templates, and automated tests remediated; only external secrets, cloud infrastructure, GitHub PR merge, Cloudflare connector, physical hardware, and 7-day hospital shadow run remain outside code).*

---

## 1. Completed & Verified Codebase Remediation Summary (Rounds 1–3)

| Area | Gap Found | Fix Applied & Verified | Status |
| --- | --- | --- | --- |
| **Dependency & Supply Chain** | Transitive CVEs (`drizzle-orm 0.38.4`, `drizzle-kit 0.30.2`, `zod 3.x`, `shell-quote`, `semver`) | Upgraded to `drizzle-orm 0.45.4`, `drizzle-kit 0.31.11`, `zod 4.6.7`, `shell-quote >=1.11.0`, `semver >=7.8.6`; `corepack pnpm audit --prod` reports **`0/0/0/0`** (`Critical/High/Moderate/Low`). | **DONE** |
| **P0 Financial Idempotency** | `Drizzle 0.45` wraps PG `23505` inside `err.cause`; `claimInFlightIdempotency` failed open | Fixed [idempotency.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/idempotency.ts) and [ClinicalWorkflowRepository.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/ClinicalWorkflowRepository.ts) to check `err.cause.code`/`message` and fail closed (`claimed: false`). `p0-scalability` Test 12 (`50->1`) & Test 14 (`3->1`) pass. | **DONE** |
| **Silent Production DB Error Swallowing** | `RadiologyRepository.ts` swallowed PG `23503`/`42501` errors in prod | Removed silent swallowing in [RadiologyRepository.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/RadiologyRepository.ts) — throws fail-closed in production. | **DONE** |
| **Startup PG 18 RLS Seed Error** | Boot logged `new row violates row-level security policy for table "branches"` | Wrapped `core.branches` inserts in HMAC-verified super-admin RLS context in [universal-seed.ts](file:///d:/DOC%20SEARCH/packages/database/src/seeds/universal-seed.ts) and [RealAuthService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/core/RealAuthService.ts). Live boot: `STARTUP_PG_ERRORS=0`. | **DONE** |
| **DR Backup RLS Data Loss & Password Leak** | `dr-backup-engine.mjs` logged full DB URL with password & used `docsearch_app` (`NOBYPASSRLS`) omitting rows | Redacted DB URL, added `rolsuper`/`rolbypassrls` warning, preferred `BACKUP_DATABASE_URL` / `MIGRATION_DATABASE_URL`, accepted `BACKUP_ENCRYPTION_KEY`. Restored **`9 schemas, 586 tables, 42,792 rows`** in `22.94s` with `0` loss. | **DONE** |
| **API Input Validation & Proto-Pollution** | `43` remaining mutation route files lacked Zod guards; `/public/kiosk/check-in` & `/public/booking/:slug/confirm` lacked per-route rate limits; `/patient/intake/submit` lacked session auth | Added [request-validation.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/request-validation.ts) (`SafeObjectBodySchema` rejecting non-objects, depth `>12`, keys `>250`, `__proto__`/`constructor`/`prototype`). Applied to all remaining `43` route files (**`0` mutation route files without Zod**). Protected `/patient/intake/submit` with `verifyPatientSessionToken` + Zod, added rate limits to public kiosk (`30/min`), public booking (`20/min`, `crypto.randomInt`), reel reports (`10/min`), and offline license import (`15/min`). | **DONE** |
| **Frontend Cookie/CSRF Migration** | `94` frontend files issued direct `fetch()` without `credentials: 'include'` or `x-csrf-token` | Added origin-checked `secureFetch()` to all 4 apps (`company-platform`, `partner-platform`, `patient-app`, `landing-page`) and migrated **`215` API `fetch()` calls** (`0` real API callers missing creds/CSRF; loopback USB hardware bridge untouched). | **DONE** |
| **Frontend Production URLs** | Hardcoded `localhost`/`127.0.0.1` URLs across portals, PDFs, WebRTC & Ghost exit | Created env-driven `portal-urls.ts` helpers in `company-platform`, `partner-platform`, and `patient-app`; migrated all remaining non-fallback URLs (`FounderLogin.tsx`, `EmployeeDirectoryView.tsx`, `Partner360BigScreenModal.tsx`, `PartnerListView.tsx`, etc.). | **DONE** |
| **Free Mode UI Consistency** | Stale upgrade prices & expiry lockout overlay shown in Free Mode | Updated [PartnerPlatformShell.tsx](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/PartnerPlatformShell.tsx) and [PartnerAccountPlanView.tsx](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/PartnerAccountPlanView.tsx) so `LIFETIME_FREE_SUBSCRIPTIONLESS` / `basePrice === 0` displays **100% Free Lifetime Access** with no expiry lockout overlay while keeping hospital-to-patient billing intact. | **DONE** |
| **Browser Bundle Cleanliness** | Node builtins (`node:crypto`, `node:os`, `node:fs`, `node:path`) leaked into Vite builds | Removed Node-only exports from `@docsearch/shared-core` barrel; migrated backend consumers to `@docsearch/shared-core/server`. **`0` Vite `node:*` warnings** and **`0` `.map` files** in `dist/bundle/`. | **DONE** |
| **Docker, NGINX & K8s Hardening** | PG 18 mount mismatch, unauth Redis, `:latest` PgBouncer, Node 20 EOL, dropped NGINX headers in `location`, outdated K8s secrets/headers, `.env.production.example` mismatches | Fixed PG 18 volume `/var/lib/postgresql`, Redis `--requirepass` + `REDISCLI_AUTH`, pinned `edoburu/pgbouncer:v1.26.2-p0`, standardized **Node 22 LTS** across all Dockerfiles & 5 GitHub workflows, extracted [security-headers.conf](file:///d:/DOC%20SEARCH/docker/nginx/security-headers.conf) included in `server`, static, and SPA locations, hardened `nginx-production-ingress.conf` (`DENY` / `frame-ancestors 'none'`), updated `k8s/03-configmaps.yaml`, `k8s/04-secrets.yaml`, `k8s/20-ingress.yaml` (`23/23` checks pass), fixed `.env.production.example` (`REDIS_URL`, `RATE_LIMIT_TIME_WINDOW`, 64-hex `BACKUP_ENCRYPTION_KEY`, `DATABASE_CONTEXT_SECRET`, `FREE_PLATFORM_MODE=true`), and upgraded `deploy/deploy-production.sh`. | **DONE** |
| **Root Ops Docs** | Missing root `README.md` & `SECURITY.md`; stale paths (`prisma`, `controllers`) in `PROJECT_IMPLEMENTATION_STATUS.md` | Created [README.md](file:///d:/DOC%20SEARCH/README.md) & [SECURITY.md](file:///d:/DOC%20SEARCH/SECURITY.md); synced [PROJECT_IMPLEMENTATION_STATUS.md](file:///d:/DOC%20SEARCH/docs/certification/PROJECT_IMPLEMENTATION_STATUS.md) and `docs/security/*`. | **DONE** |

---

## 2. Remaining Non-Code Items Required Before Public Hospital Go-Live (External Blockers)

These items **cannot** be completed from source code alone and MUST be executed by the operator / infrastructure owner before accepting live patient traffic:

1. **Merge PR on GitHub:** Review and merge `audit/master-forensic-remediation` -> `main` (keep branch protection & CI gates enabled).
2. **Cloudflare Tunnel Connector (`docsearch.dpdns.org` Error `1033`):** Run `cloudflared tunnel run --token <TOKEN>` on the host (existing `C:\Users\alamr\.cloudflared\cert.pem` belongs to a different account — do not overwrite it).
3. **Provision Production Secrets (Secret Manager / AWS ESO / `.env.production`):**
   - `JWT_SECRET`, `ENCRYPTION_KEY`, `DATABASE_CONTEXT_SECRET`, `BACKUP_ENCRYPTION_KEY` (64 hex chars), `POSTGRES_PASSWORD`, `REDIS_PASSWORD`
   - `FOUNDER_MASTER_KEY`, Base32 `FOUNDER_TOTP_SECRET`
   - Webhook/callback secrets: `RAZORPAY_WEBHOOK_SECRET`, `META_WA_WEBHOOK_VERIFY_TOKEN`, `META_WA_APP_SECRET`, `UPI_SOUNDBOX_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `ABDM_CALLBACK_SECRET`, `WEBHOOK_DISPATCH_SECRET`
   - S3/Object storage credentials (`S3_BUCKET_NAME`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`) and `CERTBOT_EMAIL`
4. **Managed Production Infrastructure:**
   - HA PostgreSQL 18 with `DATABASE_SSL=true`, least-privilege `docsearch_app`, and dedicated `BACKUP_DATABASE_URL` backup role (`BYPASSRLS`)
   - HA Redis 7 with TLS (`rediss://`) and auth; enable `REQUIRE_REDIS_IN_PROD=true`
   - Enroll all `SUPER_ADMIN` / `COMPANY_ADMIN` / `HOSPITAL_ADMIN` accounts in TOTP MFA, then enable `REQUIRE_ADMIN_MFA=true`
5. **Regulated Healthcare & Payment Live Credentials:**
   - NHA ABDM production client ID/secret & Class 3 DSC
   - NHA NHCX participant credentials
   - GST NIC ASP/GSP E-Invoice credentials
   - Meta WhatsApp Cloud API token, TRAI DLT SMS (`MSG91`/`Gupshup`/`Twilio`), SMTP/Gmail, Firebase `google-services.json` / `GoogleService-Info.plist`
6. **Progressive Architectural Follow-Ups (Post-Launch Hardening):**
   - Complete full cookie-only BFF cutover removing legacy `localStorage` JWT mirrors (`Control #14`).
   - Upgrade `parseSafeBody` routes to granular field-level domain schemas during module feature sprints (`Control #1`).
   - Generate native Android/iOS Capacitor projects for `apps/partner-platform` if app-store distribution is required (`apps/patient-app` already has `android/` & `ios/`).
   - Historical Git commits (`47290fe`, `42ba6fc`, `52ab97b`) retain legacy placeholder webhook strings (removed in `HEAD`); confirm no external system reuses them.
7. **Hospital Go-Live Validation:**
   - On-site cabling/AE Title testing for LIS analyzers (Sysmex/Roche) and radiology DICOM modalities
   - 7-day parallel hospital shadow run + formal UAT sign-off + DPDP privacy notice/DPO legal review
