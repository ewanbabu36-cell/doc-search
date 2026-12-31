# DOC SEARCH — Production Security Readiness Assessment

**Assessment Verdict:** **CONDITIONALLY PRODUCTION-READY** (Zero open Critical or High application security defects after Phase 9–19 hardening; release to multi-node public production contingent on operational secrets provisioning, Redis backing, and pre-launch items listed below).

---

## 1. Security Posture Maturity Rating

| Domain | Status | Evidence Summary |
|---|---|---|
| **Authentication & Session Security** | **HARDENED** | Node.js `scrypt` per-user salts, HS256 JWT strict claim checks, refresh token rotation + family reuse revocation, OTP rate-limit/IDOR/role lockdown, no hardcoded fallback passwords in staff/partner flows |
| **Multi-Tenant & Database Security** | **STRONG** | Non-superuser `docsearch_app` role (`rolbypassrls=false`), **449** PostgreSQL tables with `FORCE ROW LEVEL SECURITY`, unforgeable HMAC session context, fail-closed prod Pg-Mem disabled, AES-256-GCM encrypted backups |
| **API & Webhook Boundaries** | **HARDENED** | Helmet headers (`X-Frame-Options: DENY`, `nosniff`, COOP, CORP, Permissions-Policy), strict CORS allowlist, `trustProxy` for NGINX ingress, fail-closed HMAC/secret enforcement across WhatsApp/Soundbox/Telegram/Notifications/ABDM |
| **Client & Mobile Wrappers** | **HARDENED** | HTML/SVG XSS escaping in printable staff credentials & barcodes, `allowBackup="false"`, release `network_security_config.xml` stripped of user CAs, Capacitor `cleartext` gated behind live-reload flag, `0` `.map` source maps in prod bundles |
| **Infrastructure & Deployment** | **HARDENED** | PACS subnet & bearer-token lockdown, compose `${VAR:?}` mandatory secrets, Redis auth, `k8s/04-secrets.yaml` sanitized, plaintext `deploy/pgbouncer/userlist.txt` removed and gitignored, `deploy-production.sh` rotates all secrets & applies `chmod 600` |

---

## 2. Mandatory Pre-Production Go-Live Checklist

Before deploying any production environment:

1. **Provision & Rotate All Production Secrets (`env` / Vault / K8s Secrets):**
   - Generate unique >=32-char cryptographic secrets for `JWT_SECRET`, `LICENSE_HMAC_SECRET`, `ENCRYPTION_KEY`, `CONTEXT_HMAC_SECRET`, `BACKUP_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, and `REDIS_PASSWORD` (rotate any historical dev passwords previously seen in earlier git history commits of `.env.example` / `userlist.txt`).
   - Set dedicated webhook secrets (`META_WA_APP_SECRET`, `META_WA_WEBHOOK_VERIFY_TOKEN`, `UPI_SOUNDBOX_WEBHOOK_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `NOTIFICATION_WEBHOOK_SECRET`, `ABDM_CALLBACK_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PACS_AUTH_TOKEN`). Without these in `NODE_ENV=production`, webhooks and PACS intentionally fail closed (`503` / `401`).
2. **Deploy Redis for Multi-Instance Production Scaling (`REDIS_URL`):**
   - Local single-node execution falls back to `IN_MEMORY_LRU` caching and in-memory rate-limit counters. Horizontal API Gateway pods MUST configure `REDIS_URL` with `--requirepass` so rate-limit buckets, revocation caches, and distributed locks are cluster-consistent.
3. **Database Schema Verification in CI/CD:**
   - Ensure synthetic fallback user records (`RealAuthService.ts` dev fixtures with placeholder branch `88888888-8888-4888-8888-888888888801`) are never relied upon in production (already gated cleanly in prod; also fixes the 2 failures observed in standalone `lead-onboarding-crm-auth.test.mjs`).

---

## 3. Recommended Post-Launch Security Engineering Backlog

These items do not represent exploitable Critical/High defects today due to existing compensating controls, but should be scheduled to elevate the platform from **Conditioned Production-Ready** to **Full Enterprise Tier**:

1. **Major Dependency Upgrades (`pnpm audit --prod` 2 High advisories):**
   - Plan a dedicated upgrade sprint from `drizzle-orm@0.38.4` to `>=0.45.2` (currently mitigated: `0` calls to `sql.identifier()`) and `zod@3.25.76` to `v4 >=4.6.6` (currently mitigated: Fastify `bodyLimit: 10MB` + rate limits).
2. **Distributed Store Migration for Remaining `29` In-Memory `Map` Caches:**
   - Move ephemeral operational maps (e.g., `activeEmergencies` in `code-blue.routes.ts`) to PostgreSQL or Redis prior to active-active multi-pod deployment.
3. **Structured Error Telemetry & Schema Expansion:**
   - Systematically replace the `723` empty `catch {}` blocks with contextual warning/metric logging so silent failures cannot mask anomalous behavior.
   - Expand explicit Zod `.strict()` request body validation from `104` route handlers across remaining legacy endpoints.
4. **Database Rollback Scripts & Legal Compliance Pages:**
   - Generate paired `rollbacks/*.sql` scripts alongside forward Drizzle migrations (`125` SQL files currently have 1 rollback script).
   - Replace static Privacy Policy / Terms & Conditions text labels in `DocSearchLandingPage.tsx` and `FullPageRegistrationView.tsx` with published legal documents/routes (`PRIVACY.md` / `TERMS.md` + UI modals).
5. **Rootless NGINX Web Container:**
   - Update `docker/Dockerfile.web-app` from default nginx root master to an unprivileged `nginxinc/nginx-unprivileged` base image.
