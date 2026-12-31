# Project Implementation Status: DocSearch Hospital Operating System & Multi-Tenant Clinical ERP

**Audit Date:** January 1, 2027 *(Synced to `audit/master-forensic-remediation`)*  
**Auditor:** Independent Principal Enterprise Architect & Application Security Auditor  
**Audit Scope:** Full Monorepo Source Tree, Build Artifacts, PostgreSQL 18.4 Schema & RLS, Security Controls, CI/CD, Docker & Kubernetes Manifests  
**Overall Verdict:** **`CONDITIONAL GO`** — All codebase, security, build, test, and container/K8s controls remediated; only external infrastructure, secrets, hardware, and PR merge gates remain.

---

## 1. Executive Architecture Inventory

DocSearch is an enterprise-grade, multi-tenant Hospital Operating System (HOS) and Clinical ERP tailored for single-doctor clinics, pathology labs, pharmacies, and multi-specialty hospitals. By default it operates in **100% Free & Subscription-Less Mode** (`FREE_PLATFORM_MODE=true` + HQ `globalFreeModeEnabled`), keeping KYC, RBAC, MFA, tenant RLS, kill-switches, and hospital-to-patient billing fully active.

```mermaid
graph TD
    subgraph Clients ["Client Layer (Web / Mobile / PWA)"]
        Landing["Landing Page (apps/landing-page:5175)"]
        Patient["Patient Web/PWA + Capacitor (apps/patient-app:5174)"]
        Partner["Hospital Clinical ERP PWA (apps/partner-platform:5173)"]
        Company["SuperAdmin HQ Governance (apps/company-platform:5177)"]
    end

    subgraph Gateway ["API & Application Gateway"]
        APIGateway["Fastify 5 API Gateway (apps/api-gateway:4000)"]
        RateLimiter["Redis / Memory NAT-Safe Rate Limiter"]
        AuthGuard["JWT HS256 / HttpOnly Cookie / CSRF / TOTP MFA / RBAC"]
    end

    subgraph CorePackages ["Shared Core & Domain Libraries"]
        SharedCore["@docsearch/shared-core (browser-safe) + /server"]
        SharedAuth["@docsearch/auth (scrypt, RFC 6238 TOTP MFA, JWT, Redis Lock)"]
        UIKit["@docsearch/ui-kit (React 18 Design System)"]
        APIContracts["@docsearch/api-contracts (Zod v4 Schemas & DTOs)"]
    end

    subgraph DataLayer ["Data & Persistence Layer"]
        DBPkg["@docsearch/database (Drizzle ORM 0.45.4, HMAC RLS)"]
        Postgres["PostgreSQL 18.4 (586 tables, FORCE RLS, docsearch_app)"]
        RedisQueue["Redis 7 (Distributed Rate Limit & Locks)"]
    end

    subgraph ExternalServices ["External Healthcare Integrations"]
        ABDM["ABDM Bridge (M1 ABHA, M2 Care Context, M3 FHIR R4)"]
        NHCX["NHA NHCX Insurance Adjudication Engine"]
        LIS["LIS Machine Engine (ASTM E1381/E1394, HL7 MLLP)"]
        PACS["DICOM PACS Server (DIMSE C-STORE / DICOMweb:8042)"]
        NIC["NIC E-Invoice / E-Way Bill GST Engine"]
        Payment["Razorpay / Webhook Settlement (Fail-Closed HMAC)"]
    end

    Clients --> Gateway
    Gateway --> CorePackages
    Gateway --> DataLayer
    Gateway --> ExternalServices
    DBPkg --> Postgres
```

---

## 2. Verified Workspace Monorepo Structure

| Package / Application Path | Package Name | Responsibility | Key Stack |
| :--- | :--- | :--- | :--- |
| `packages/shared-core` | `@docsearch/shared-core` | Browser-safe errors, logging, redaction, sanitization, campaign/pricing helpers; Node-only cache/locks/outbox under `@docsearch/shared-core/server` | TypeScript 5.7, Zod 4.6.7 |
| `packages/auth` | `@docsearch/auth` | Salted `scrypt` password hashing, RFC 6238 TOTP MFA + recovery codes, HS256 JWT issuance/verification, Redis distributed lock | Node.js `crypto`, `ioredis` |
| `packages/database` | `@docsearch/database` | Drizzle ORM schema, 79 SQL migrations, HMAC-signed RLS client (`core.verify_and_set_context`), baseline seeds | Drizzle ORM `0.45.4`, `pg`, PostgreSQL `18.4` |
| `packages/api-contracts` | `@docsearch/api-contracts` | End-to-end Zod v4 schemas and DTOs (`.guid()` compatible with PG UUIDs) | Zod `4.6.7`, TypeScript |
| `packages/ui-kit` | `@docsearch/ui-kit` | Shared React 18 design system & accessible UI primitives | React 18, CSS tokens |
| `apps/api-gateway` | `@docsearch/api-gateway` | Central Fastify 5 backend (`112` route modules, `100%` of mutation-bearing routes guarded by Zod / `SafeObjectBodySchema`), webhooks, SSE/WebSockets | Fastify `5.12.5`, `ioredis`, `nodemailer` |
| `apps/partner-platform` | `@docsearch/partner-platform` | Hospital, Clinic, Pathology LIMS & Pharmacy POS ERP (PWA) | React 18, Vite 6.4 |
| `apps/patient-app` | `@docsearch/patient-app` | Aarogya360 Patient Portal & PWA + native `android/` & `ios/` Capacitor builds | React 18, Vite 6.4, Capacitor |
| `apps/company-platform` | `@docsearch/company-platform` | HQ SuperAdmin Cockpit: KYC, partner governance, kill-switches, licenses | React 18, Vite 6.4 |
| `apps/landing-page` | `@docsearch/landing-page` | Public discovery, onboarding, ROI calculator & booking portal | React 18, Vite 6.4 |

---

## 3. Runtime & Supply-Chain Baseline

- **Node.js:** `>=22.0.0` (Node 22 LTS across all Dockerfiles & 5 GitHub Actions workflows; verified locally on Node `v24.22.0`)
- **Database:** PostgreSQL `18.4` (Docker volume mount fixed to `/var/lib/postgresql` for PG 18+ `PGDATA` layout)
- **ORM & Validation:** `drizzle-orm 0.45.4`, `drizzle-kit 0.31.11`, `zod 4.6.7`
- **Production Audit:** `corepack pnpm audit --prod` -> `{"info":0,"low":0,"moderate":0,"high":0,"critical":0}`
- **Containers:** Multi-stage non-root Dockerfiles (`node:22-alpine`, `nginx:1.27-alpine`), pinned `edoburu/pgbouncer:v1.26.2-p0`, Redis `--requirepass` + `REDISCLI_AUTH` healthcheck, `*.map` stripped from served bundles, shared NGINX `security-headers.inc` included in every `location` block that sets `add_header`.

---

## 4. Verified Multi-Port Local Supervisor Topology (`scripts/start-all.js`)

| Port | Service |
| :--- | :--- |
| `5432` | Native PostgreSQL `18.4` (`docsearch_app` least-privilege + RLS) |
| `4000` | Fastify 5 API Gateway |
| `5173` | Partner Clinical ERP Platform (`partner-platform`) |
| `5174` | Aarogya360 Patient App (`patient-app`) |
| `5175` | Public Marketing & Onboarding Portal (`landing-page`) |
| `5177` | Company HQ SuperAdmin Tower (`company-platform`) |
| `3000` | Unified Gateway Hub |
| `8042` | Radiology PACS DICOMweb Bridge (DICOM C-STORE: `11112`) |
| `18080` | Local Hardware Agent / Printer / Biometric Bridge |

---

## 5. Module Readiness Matrix (Authoritative Paths)

| Domain Module | Verified Implementation Path | Status |
| :--- | :--- | :--- |
| **Multi-Tenant RLS & Fail-Closed DB** | [client.ts](file:///d:/DOC%20SEARCH/packages/database/src/client.ts), [engine-rls.ts](file:///d:/DOC%20SEARCH/packages/database/src/security/engine-rls.ts) | **CODE COMPLETE & VERIFIED** |
| **Auth, TOTP MFA, Cookies & CSRF** | [auth-guard.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/auth-guard.ts), [MfaService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/security/MfaService.ts), [auth.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/auth.routes.ts) | **CODE COMPLETE & VERIFIED** |
| **Input Validation & Proto-Pollution Defense** | [request-validation.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/request-validation.ts) + `112` route modules | **CODE COMPLETE & VERIFIED** |
| **Free Subscription-Less Mode** | [env.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/config/env.ts), [commercial-guard.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/commercial-guard.ts), [PartnerAccountPlanView.tsx](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/PartnerAccountPlanView.tsx) | **CODE COMPLETE & VERIFIED** |
| **Financial Idempotency (Drizzle 0.45)** | [idempotency.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/plugins/idempotency.ts) | **CODE COMPLETE & VERIFIED** |
| **Encrypted DR Backup & Restore** | [dr-backup-engine.mjs](file:///d:/DOC%20SEARCH/scripts/dr-backup-engine.mjs), [automated-encrypted-backup-cron.mjs](file:///d:/DOC%20SEARCH/scripts/automated-encrypted-backup-cron.mjs) | **CODE COMPLETE & VERIFIED** *(Needs prod `BACKUP_ENCRYPTION_KEY` + S3 bucket)* |
| **ABDM M1–M3 & FHIR R4** | [abdm.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/abdm.routes.ts), [AbdmGatewayService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/AbdmGatewayService.ts) | **AWAITING PROD CREDS** *(NHA Class 3 DSC / ABDM keys)* |
| **LIS Analyzers & PACS Modalities** | `apps/api-gateway/src/services/partner/Radiology*`, `scripts/docsearch-pacs-server.mjs` | **AWAITING HARDWARE** *(On-site Sysmex/Roche & modality AE Title)* |
| **GST E-Invoice / NHCX / WhatsApp / Payments** | `apps/api-gateway/src/routes/webhooks/*`, `apps/api-gateway/src/routes/communication/*` | **AWAITING PROD CREDS** *(Fail-closed `503` when unset)* |
| **Partner Native Mobile Apps** | `apps/partner-platform/capacitor.config.ts` (`android/` & `ios/` not generated yet) | **WEB/PWA READY** *(Patient App has `android/` & `ios/`)* |
