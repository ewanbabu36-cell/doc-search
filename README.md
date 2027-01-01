# DOC SEARCH — Enterprise Healthcare Operating System

**DOC SEARCH** is a multi-tenant, PostgreSQL 18 Row-Level Security (RLS) healthcare operating system covering Hospitals, Clinics, Pathology Labs, Pharmacies, and Patients.

## Operating Model — 100% Free & Subscription-Less Mode

By default, DocSearch runs in **100% Free & Subscription-Less Mode** (`FREE_PLATFORM_MODE=true` + HQ `globalFreeModeEnabled`):
- Zero SaaS subscription fees, plan expiry lockouts, or seat quotas for verified healthcare partners.
- Hospital-to-patient billing, GST invoicing, pharmacy POS, and TPA/PM-JAY claims remain 100% functional.
- Security controls remain strictly enforced: KYC verification gate, RBAC/SoD, RFC 6238 TOTP MFA, HMAC-signed PostgreSQL 18 RLS, audit hash chains, and HQ kill-switches.

## Architecture & Workspace Apps

| Package / App | Purpose | Default Dev Port |
| --- | --- | --- |
| `apps/api-gateway` | Fastify 5 API Gateway, RBAC, RLS context, webhooks, AI copilots, SSE | `4000` |
| `apps/partner-platform` | Hospital, Clinic, Pathology LIMS & Pharmacy OS (React/Vite PWA) | `5173` |
| `apps/patient-app` | Aarogya360 Patient Mobile App & PWA (`android/` & `ios/` Capacitor projects) | `5174` |
| `apps/landing-page` | Public discovery, onboarding, ROI calculator & booking portal | `5175` |
| `apps/company-platform` | HQ SuperAdmin governance, KYC verification, licenses & kill-switches | `5177` |
| `packages/shared-core` | Shared browser-safe utilities & `@docsearch/shared-core/server` Node primitives | — |
| `packages/database` | Drizzle ORM (`0.45.x`), PostgreSQL 18 schema (594 tables), migrations (`80/80`) & RLS | `5432` |
| `packages/auth` | JWT HS256, `scrypt` password hashing, RFC 6238 TOTP MFA, Redis lock manager | — |
| `packages/api-contracts` | Shared Zod v4 DTOs and API contracts | — |
| `packages/ui-kit` | Shared React design system components | — |

## Quick Start (Local Development)

Requirements: **Node.js >= 22 LTS**, **pnpm >= 9** (via `corepack`).

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm build
node scripts/start-all.js
```

## Verification & Quality Gates

```bash
corepack pnpm -r build
corepack pnpm -r typecheck
corepack pnpm exec eslint . --max-warnings=0
corepack pnpm audit --prod
```

Security & RLS suites:

```bash
node tests/security/adversarial-security-audit.mjs
node tests/security/p0-production-security-audit.mjs
node --env-file=.env --test --test-concurrency=1 packages/database/test/*.test.mjs
```

## Production Deployment

- **Docker Compose:** See [docker-compose.yml](docker-compose.yml), [docker-compose.prod.yml](docker-compose.prod.yml), [docker-compose.scale.yml](docker-compose.scale.yml), and [.env.docker.example](.env.docker.example).
- **Kubernetes:** See [k8s/](k8s/) manifests (`00-namespace.yaml` through `20-ingress.yaml`). Note: configure real secrets via AWS Secrets Manager / External Secrets Operator before deploying.
- **Encrypted DR Backups:** `scripts/automated-encrypted-backup-cron.mjs` and `scripts/dr-backup-engine.mjs` require `BACKUP_ENCRYPTION_KEY` (64 hex chars) and `BACKUP_DATABASE_URL` / `MIGRATION_DATABASE_URL` in production.

## Security & Certification Documentation

- [SECURITY.md](SECURITY.md) — Vulnerability disclosure & core security controls.
- [docs/certification/PRODUCTION_READINESS_FINAL_AUDIT.md](docs/certification/PRODUCTION_READINESS_FINAL_AUDIT.md) — Evidence-based production readiness audit & external blockers.
- [docs/security/SECURITY_FINAL_CERTIFICATION.md](docs/security/SECURITY_FINAL_CERTIFICATION.md) — 20-control security assessment.
