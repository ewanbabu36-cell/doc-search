# DOC SEARCH — Secret Exposure, Environment & Git History Audit

---

## 1. Environment & Secret Configuration Security

1. **Startup Fail-Closed Validation ([env.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/config/env.ts)):**
   - Rejects weak/default secrets in `NODE_ENV=production` for `JWT_SECRET`, `LICENSE_HMAC_SECRET`, `ENCRYPTION_KEY`, `CONTEXT_HMAC_SECRET`, `META_WA_WEBHOOK_VERIFY_TOKEN`, and `UPI_SOUNDBOX_WEBHOOK_SECRET`.
   - Verified by `packages/auth/test/wave1-security.test.mjs` (`TEST 17–18`) and `tests/security/p0-production-security-audit.mjs` (`TEST 1–3`).
2. **Webhook Secret Remediations:**
   - **Meta WhatsApp ([WhatsAppEngagementService.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/services/partner/WhatsAppEngagementService.ts)):** Eliminated hardcoded `APP_SECRET: 'docsearch_wa_app_secret_prod_64char_token_value'`.
   - **UPI Soundbox, Telegram, Notifications, ABDM:** Eliminated hardcoded default secrets; production returns `503` if required webhook secret environment variables are unconfigured.
3. **Credential Generation & Password Storage:**
   - Removed `'123456'` fallback in `StaffAdministrationRepository.ts` and `'PartnerPass2026!'` in `partner.routes.ts`.
   - Stopped saving plaintext passwords/reset passwords into DB JSON metadata columns or exposing temporary passwords in API messages.

---

## 2. Infrastructure, Compose, Kubernetes & PgBouncer Hardening

| File | Vulnerability Fixed | Current State |
|---|---|---|
| [docker-compose.yml](file:///D:/DOC%20SEARCH/docker-compose.yml) | Contained static fallback DB/Redis/secret values | Enforces required `${VAR:?...}` interpolation (fails compose startup if secrets missing); enables Redis `--requirepass` |
| [docker-compose.scale.yml](file:///D:/DOC%20SEARCH/docker-compose.scale.yml) | Static PgBouncer/Redis/API secret fallbacks | Hardened with `${VAR:?...}` required env variables and authenticated Redis |
| [k8s/04-secrets.yaml](file:///D:/DOC%20SEARCH/k8s/04-secrets.yaml) | Included non-empty sample/dev credentials | Replaced with `REPLACE_WITH_...` templates + ExternalSecrets/Vault guidance |
| [deploy/deploy-production.sh](file:///D:/DOC%20SEARCH/deploy/deploy-production.sh) | Did not rotate `ENCRYPTION_KEY`, `REDIS_PASSWORD`, or `BACKUP_ENCRYPTION_KEY` and left loose permissions | Added automated high-entropy secret substitution for all secret keys and `chmod 600` on generated `.env` |
| [deploy/pgbouncer/userlist.txt.example](file:///D:/DOC%20SEARCH/deploy/pgbouncer/userlist.txt.example) | Tracked plaintext `deploy/pgbouncer/userlist.txt` in git | Untracked & removed plaintext `deploy/pgbouncer/userlist.txt`; added to [`.gitignore`](file:///D:/DOC%20SEARCH/.gitignore); kept sanitized `.example` template only |
| [`.env.example`](file:///D:/DOC%20SEARCH/.env.example), [`.env.production.example`](file:///D:/DOC%20SEARCH/.env.production.example) | Included default secret strings | Replaced with safe placeholder instructions (`CHANGE_ME_...`) |

---

## 3. Git History, Production Bundle & Static Regression Scans

- **Git History Scan (`git log --all -E -G`):**
  - **0 live private keys** (`BEGIN ... PRIVATE KEY`), **`0` `sk_live_`**, **`0` `rzp_live_`**, and **`0` Google `AIza...` API keys** detected in git commit history.
  - Non-secret matches were restricted to documented test fixture `AKIAIOSFODNN7EXAMPLE` in `scripts/test-market-launch-readiness.mjs`, UI prefix label placeholder in `ApiKeyVaultManagerModal.tsx`, and historic `.env*.example` template values + prior commit of `deploy/pgbouncer/userlist.txt` (untracked & removed in working tree; since historical local dev password strings appeared in earlier commits of `userlist.txt` / `.env*.example`, **full secret rotation before any public/production deployment is mandatory**, while avoiding destructive `git filter-repo` history rewrites per audit policy).
- **Phase 19 Static Secret Regression Check (`Select-String` across `apps/api-gateway/src`):**
  - **`0` occurrences** of `'PartnerPass2026!'`, `'docsearch_wa_app_secret_prod_64char_token_value'`, or `'window.onload ='`.
  - `'123456'` matches only non-credential items (sample CSV phone in `migration.routes.ts`, barcode GTIN `'08901234567891'`, corporate CIN placeholder `U72900MH2024PTC123456`, phone fallback `080-12345678`, test hashes, and explicit `payload.otp === '123456'` **rejection** in production in `patient-mobile.routes.ts`).
- **Frontend Bundle Leak Check:** Verified `0` `.map` source maps and `0` backend secrets or tokens across built frontend bundles.

---

## 4. PII & PHI Masking Hygiene

- **Notification Webhook Logs (`notification-webhook.routes.ts`):** Stripped raw JSON webhook body/PII from `logger.info`, logging only `{ provider, status, messageId }`.
- **Aadhaar & ABHA Privacy:** Verified masked output in `tests/security/p0-production-security-audit.mjs` (`TEST [10]`) and `tests/security/phase1-remediation-negative-tests.test.mjs` (`NEGATIVE TEST 07`).
- **Firebase / Mail Integration:** Runtime logs only masked email/project identifiers (`he***h@gmail.com`). Never committed raw service-account credentials to source files.
