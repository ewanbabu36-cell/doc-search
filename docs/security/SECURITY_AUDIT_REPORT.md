# DOC SEARCH — Enterprise Security Audit Report

**Audit Scope:** Full-Stack Repository (`D:\DOC SEARCH`) — Frontend Portals, API Gateway, Databases, Auth/RBAC Engine, Mobile Wrappers (Android/Capacitor), PACS Gateway, CI/CD, Docker/Kubernetes/Terraform Infrastructure
**Audit Method:** Two-pass evidence-based architectural audit (Phases 1–18 remediation + Phase 19 independent re-verification + automated security, RLS, load, and failure-injection suites)
**Database Engine Verified:** Native PostgreSQL 18.4 (`docsearch` on `127.0.0.1:5432`) as least-privilege role `docsearch_app` (`rolsuper=false`, `rolbypassrls=false`)
**Report Date:** 2026-12-07

---

## 1. Executive Summary

A complete security audit, controlled remediation pass, and independent second verification audit were conducted across all **2,038 TypeScript/TSX source files (755,791 LOC)** spanning:
- `apps/api-gateway` (336 TS files, 172,676 LOC, 112 route modules, 1,616 HTTP endpoints)
- `apps/partner-platform` (1,032 files, 347,218 LOC + Capacitor mobile wrapper)
- `apps/company-platform` (401 files, 133,363 LOC)
- `apps/patient-app` (32 files, 13,786 LOC + Android/Capacitor mobile wrapper)
- `apps/landing-page` (16 files, 14,917 LOC)
- Shared workspace libraries (`packages/api-contracts`, `packages/auth`, `packages/database`, `packages/shared-core`, `packages/ui-kit`)
- Deployment & infrastructure (`docker/`, `k8s/`, `deploy/`, `infra/`, `.github/workflows/`, `scripts/`)

Prior to this audit's remediations, DOC SEARCH already possessed strong foundational controls — including salted Node.js `scrypt` password hashing (`$scrypt$N=16384,r=8,p=1$...`), HS256 JWT issuance/rotation with reuse detection, unforgeable HMAC-signed PostgreSQL session GUCs (`withSecurityContext`), and **449 PostgreSQL tables with `ENABLE` + `FORCE ROW LEVEL SECURITY`**.

However, Phase 1–17 auditing uncovered **2 Critical**, **10 High**, **4 Medium**, and **3 Low** vulnerabilities across patient OTP takeover IDOR, fail-open/hardcoded webhook secrets, staff password provisioning/privilege escalation, DOM XSS in print dialogs, Android release backup/cleartext exposure, unauthenticated PACS ingress, and plaintext PgBouncer credential tracking.

All **Critical**, **High**, **Medium**, and **Low** implementation defects discovered in the application, mobile wrappers, and deployment manifests have been **remediated and independently verified**. The remaining architectural/dependency advisories (such as the major-version-gated `drizzle-orm` and `zod` npm advisories and horizontal Redis scale dependency) are documented honestly with mitigating controls in [PRODUCTION_SECURITY_READINESS.md](file:///D:/DOC%20SEARCH/docs/security/PRODUCTION_SECURITY_READINESS.md).

---

## 2. Project Architecture Inventory

| Layer / Component | Path | Technology / Runtime | Port (Localhost) |
|---|---|---|---|
| **API Gateway** | `apps/api-gateway` | Node.js v24.22.0, Fastify 5.12.8, TypeScript, Drizzle ORM 0.38.4 | `4000` (`/health` HTTP `200`) |
| **Partner Platform** | `apps/partner-platform` | React, Vite 6.4.3, Tailwind, Capacitor (Android/iOS) | `5173` (HTTP `200`) |
| **Patient App** | `apps/patient-app` | React, Vite 6.4.3, Capacitor Android wrapper | `5174` (HTTP `200`) |
| **Landing Page** | `apps/landing-page` | React, Vite 6.4.3 | `5175` (HTTP `200`) |
| **Company HQ Platform** | `apps/company-platform` | React, Vite 6.4.3 | `5177` (HTTP `200`) |
| **Unified Gateway Hub** | `scripts/unified-gateway.mjs` / `start-all.js` | Node HTTP reverse proxy + dev launcher | `3000` (HTTP `200`) |
| **PACS DICOM Gateway** | `scripts/docsearch-pacs-server.mjs` | Node HTTP DICOMweb/PACS bridge | `8042` (`/health` HTTP `200`) |
| **Primary Database** | PostgreSQL 18.4 (`packages/database`) | PostgreSQL 18.4, 7 non-system schemas, 586 base tables (`relkind='r'`), 470 RLS policies | `5432` (Active) |
| **Auth & Security Core** | `packages/auth` | Custom HS256 JWT + `scrypt` (`packages/auth/src/password-service.ts`, `token-service.ts`) | Library |

---

## 3. Audit Scope & Finding Summary

| Severity | Identified | Remediated & Verified | Open / Accepted Residual Risk | Notes |
|---|---|---|---|---|
| **Critical** | 2 | **2** (`100%`) | 0 | `C-01` Patient OTP `selectedPatientId` IDOR takeover; `C-02` Default `'123456'` staff password + auto `'HOSPITAL_ADMIN'` escalation |
| **High** | 10 | **10** (`100%`) | 2 dependency advisories* | Webhooks (Soundbox, WhatsApp, Telegram, Notification, ABDM), ABHA/PDF token isolation, partner reset password, PACS/NGINX, Android `allowBackup` / user CA trust, compose/k8s/pgbouncer secret hygiene. (*`drizzle-orm` & `zod` major-version advisories mitigated at usage layer; see [DEPENDENCY_SECURITY_REPORT.md](file:///D:/DOC%20SEARCH/docs/security/DEPENDENCY_SECURITY_REPORT.md)) |
| **Medium** | 4 | **4** (`100%`) | Architectural roadmap items | Fake `/verify-report/:token` mock removed, DOM/SVG XSS escaped, `trustProxy` configured for NGINX, dead HQ fallback removed. Remaining hardening backlog (Zod schema coverage on remaining routes, 723 empty `catch {}` blocks, Redis backing for multi-node state) tracked in [PRODUCTION_SECURITY_READINESS.md](file:///D:/DOC%20SEARCH/docs/security/PRODUCTION_SECURITY_READINESS.md) |
| **Low** | 3 | **3** (`100%`) | Legal docs (`PRIVACY.md` / `TERMS.md`) | `DocumentVerificationRepository` path prefix boundary tightened, `RealAuthService.changePassword` async DB lookup repaired, `@typescript-eslint/*` moved to `devDependencies` |

---

## 4. Key Remediations Verified After Final Edit

1. **Patient Identity & OTP Flow (`apps/api-gateway/src/routes/patient/patient-mobile.routes.ts`):**
   - Closed cross-patient IDOR account takeover on `POST /api/v1/patient/auth/verify-otp`: `selectedPatientId` is strictly validated against `clinical.patient_contacts` (`primaryMobile`/`alternateMobile`) and `patients.metadata` phone matching the OTP-verified number (`403 FORBIDDEN` on mismatch).
   - Enforced `claims.role === 'PATIENT'` in `verifyPatientSessionToken`, eliminated `?token=` URL query-string JWT extraction from `GET /api/v1/patient/lab-reports/:id/pdf`, rejected `'123456'` alongside `'1234'` when `NODE_ENV === 'production'`, and replaced the static mock facility response on `GET /api/v1/patient/abha/records` with an authenticated PostgreSQL aggregation across `clinical.encounters`, `clinical.operational_organizations`, `clinical.operational_partners`, `clinical.investigation_orders`, and `clinical.pharmacy_prescriptions`.
2. **Webhook & External Callback Authentication (`apps/api-gateway/src/routes/` & `services/`):**
   - Removed the hardcoded fallback secret (`'docsearch_wa_app_secret_prod_64char_token_value'`) in `WhatsAppEngagementService.ts` and enforced fail-closed HMAC SHA-256 verification on `POST /api/v1/partner/whatsapp/webhook` (`503` if unconfigured in production, `401` on invalid signature).
   - Protected `POST /api/v1/partner/billing/soundbox-webhook` (bypassing TPA commercial middleware for hardware soundboxes while requiring either timing-safe `UPI_SOUNDBOX_WEBHOOK_SECRET` header or `[authenticate, requireRoles(...)]`).
   - Enforced timing-safe shared/HMAC secret checks (and `503` fail-closed when unset in `production`) across Telegram (`/api/v1/integrations/telegram/webhook`), Notification DLR (`/api/v1/webhooks/notifications/:provider`), and ABDM NHA callbacks (`/api/v1/abdm/callback/v0.5/care-contexts/on-discover`, `/consents/hip/on-notify`), plus `requireRoles(...NOTIFICATION_DISPATCH_ROLES)` on `/api/v1/notifications/dispatch`.
3. **Credential Hygiene & Privilege Escalation Prevention:**
   - Removed hardcoded `'123456'` staff fallback and `'PartnerPass2026!'` partner reset passwords (`StaffAdministrationRepository.ts`, `partner.routes.ts`); generated cryptographically random passwords (`crypto.randomBytes(9)`), stripped plaintext password fields from DB JSON metadata, stored salted `scrypt` `passwordHash`, eliminated unconditional `'HOSPITAL_ADMIN'` escalation (`roles: [mappedRole]`), and fixed `effectiveWorkEmail` propagation when callers pass `email` instead of `workEmail`.
4. **XSS, Proxy Trust, Infrastructure & Mobile Hardening:**
   - Added strict `escapeHtml` / XML escaping and removed inline `<script>window.onload=...</script>` in `CreateStaffDialog.tsx` and `unique-identifier-service.ts`.
   - Enabled Fastify `trustProxy` (`['loopback', 'linklocal', 'uniquelocal']` default in production) in `app.ts` and production startup default-token validation for `META_WA_WEBHOOK_VERIFY_TOKEN` and `UPI_SOUNDBOX_WEBHOOK_SECRET` in `env.ts`.
   - Hardened `docker-compose.yml`, `docker-compose.scale.yml`, `k8s/04-secrets.yaml`, `.env*.example`, `deploy/deploy-production.sh` (`chmod 600` + secret sed substitutions), untracked/deleted plaintext `deploy/pgbouncer/userlist.txt` (replaced with `userlist.txt.example`), locked down `/pacs/` in `docker/nginx/nginx-production-ingress.conf` + `scripts/docsearch-pacs-server.mjs` bearer auth, disabled `android:allowBackup` and release `<certificates src="user" />` trust in `apps/patient-app/android`, and gated Capacitor `cleartext` behind `CAPACITOR_LIVE_RELOAD === 'true'`.

---

## 5. Independent Certification Deliverable Index

| Report | File Path |
|---|---|
| Master Audit Overview (This Report) | [SECURITY_AUDIT_REPORT.md](file:///D:/DOC%20SEARCH/docs/security/SECURITY_AUDIT_REPORT.md) |
| Full Vulnerability Register | [SECURITY_VULNERABILITY_REGISTER.md](file:///D:/DOC%20SEARCH/docs/security/SECURITY_VULNERABILITY_REGISTER.md) |
| Remediation & Patch Verification | [SECURITY_REMEDIATION_REPORT.md](file:///D:/DOC%20SEARCH/docs/security/SECURITY_REMEDIATION_REPORT.md) |
| AuthN / AuthZ / RBAC Audit | [AUTHENTICATION_AUTHORIZATION_AUDIT.md](file:///D:/DOC%20SEARCH/docs/security/AUTHENTICATION_AUTHORIZATION_AUDIT.md) |
| API Security Audit | [API_SECURITY_AUDIT.md](file:///D:/DOC%20SEARCH/docs/security/API_SECURITY_AUDIT.md) |
| PostgreSQL & RLS Security Audit | [DATABASE_SECURITY_AUDIT.md](file:///D:/DOC%20SEARCH/docs/security/DATABASE_SECURITY_AUDIT.md) |
| Supply Chain & Dependency Audit | [DEPENDENCY_SECURITY_REPORT.md](file:///D:/DOC%20SEARCH/docs/security/DEPENDENCY_SECURITY_REPORT.md) |
| Secret, Env & Git History Audit | [SECRET_EXPOSURE_AUDIT.md](file:///D:/DOC%20SEARCH/docs/security/SECRET_EXPOSURE_AUDIT.md) |
| Test & Verification Results | [SECURITY_TEST_RESULTS.md](file:///D:/DOC%20SEARCH/docs/security/SECURITY_TEST_RESULTS.md) |
| Production Readiness Sign-Off | [PRODUCTION_SECURITY_READINESS.md](file:///D:/DOC%20SEARCH/docs/security/PRODUCTION_SECURITY_READINESS.md) |
