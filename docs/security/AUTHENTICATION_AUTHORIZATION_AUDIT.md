# DOC SEARCH — Authentication, Authorization & Access Control Audit

## 1. Authentication Architecture

| Mechanism | Implementation | Verification & Properties |
|---|---|---|
| **Password Hashing** | [password-service.ts](file:///D:/DOC%20SEARCH/packages/auth/src/password-service.ts) | Node.js `scrypt` (`N=16384, r=8, p=1, keyLen=64, saltLen=16`) producing `$scrypt$N=16384,r=8,p=1$<saltHex>$<derivedKeyHex>`; constant-time `timingSafeEqual` verification + async `hashPasswordAsync` / `verifyPasswordAsync` variants. |
| **Token Signing & Validation** | [token-service.ts](file:///D:/DOC%20SEARCH/packages/auth/src/token-service.ts) | Strictly HS256 (rejects `alg=none`, RS256, forged signatures, wrong `iss`/`aud`, missing/expired `exp`). Tested in `packages/auth/test/wave1-security.test.mjs` (`TEST 1–7`). |
| **Session & Refresh Rotation** | [PostgresSessionStore.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/services/core/PostgresSessionStore.ts) | Refresh tokens SHA-256 hashed before DB persistence (`core.sessions`); rotation revokes prior token; refresh token reuse revokes entire `tokenFamilyId`. Logout revokes session server-side; staff suspension revokes active sessions immediately. |
| **Patient OTP Authentication** | [patient-mobile.routes.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/routes/patient/patient-mobile.routes.ts) | Persistent OTP anti-bombing cooldown/rate limiting (`429`), hashed OTP storage, production rejection of `'1234'` and `'123456'`, verified `selectedPatientId` phone ownership (`403` IDOR block), `claims.role === 'PATIENT'` enforcement, and removal of `?token=` query-string auth. |
| **Fail-Closed Startup** | [env.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/config/env.ts) | In `NODE_ENV=production`, startup aborts if `JWT_SECRET`, `LICENSE_HMAC_SECRET`, `ENCRYPTION_KEY`, `CONTEXT_HMAC_SECRET`, `META_WA_WEBHOOK_VERIFY_TOKEN`, or `UPI_SOUNDBOX_WEBHOOK_SECRET` are weak/default placeholders. |

---

## 2. Authorization, Multi-Tenancy & Separation of Duties (SoD)

Enforced centrally in [auth-guard.ts](file:///D:/DOC%20SEARCH/apps/api-gateway/src/plugins/auth-guard.ts), commercial license guard (`commercial-guard.ts`), and database RLS (`withSecurityContext`):

1. **Tenant & Branch Boundary Containment:**
   - Verified JWT `tenantId` is authoritative; client headers/queries attempting cross-tenant access are rejected with `403 TENANT_ACCESS_DENIED` (`enterprise-access-control.test.mjs` Tests 01–02, `p0-p1-remediation-verification.test.mjs` P0-4).
   - Branch-scoped users attempting sibling branch queries fail closed (`403`, `enterprise-access-control.test.mjs` Test 03).
   - `PENDING` and `REJECTED` partners are blocked (`403`) from operational clinical/billing APIs while retaining read/edit access to onboarding profile routes (`P0-14`).

2. **Fine-Grained RBAC & Facility Classification Constraints:**
   - Pathology partners cannot create Pharmacy/Radiology/Doctor staff (`RBAC-1..4` `403`), Pharmacy cannot create Lab/Radiology/Doctor (`RBAC-5..8` `403`), and Clinic doctor seat quotas are serialized under per-tenant locking (`RBAC-10..12`).
   - Non-administrative staff cannot assign administrative roles, and self-role escalation is blocked (`staff-onboarding-rbac-verification.test.mjs` Tests 3–5).
   - Temporal RBAC bounds (`effective_from` / `effective_to`) block expired/future-dated roles (`TRBAC-BG-1`), while break-glass clinical access generates immutable hash-chained audit events.
   - Non-clinical roles (`RECEPTION`, `FINANCE`) are blocked (`403`) from AI SOAP approval, DDI override, sepsis acknowledgment, panic acknowledgment, and notification dispatch (`P0-004` + `security-hardening-remediation.test.mjs` Test 5).

3. **Maker-Checker & Action Separation:**
   - `RBACEvaluator` strictly separates `VIEW != EDIT != DELETE != SHARE != PRINT != EXPORT` (`enterprise-access-control.test.mjs` Tests 04–06).
   - Cashiers cannot issue or self-approve refunds (`Tests 07–08`), Lab Technicians cannot verify lab reports (`Test 09`), and an HQ uploader cannot approve/verify their own compliance document (`P0-13`, `DB-5`).

---

## 3. Remediated Auth & Privilege Flaws

| Vulnerability | Remediation Applied |
|---|---|
| Patient OTP `selectedPatientId` takeover | Cross-checked `patientContacts` + `patients.metadata` phone against OTP-verified `last10`; mismatch returns `403`. |
| Hardcoded `'123456'` / `'PartnerPass2026!'` credentials | Replaced with `crypto.randomBytes(9)` high-entropy random generation; plaintext deleted from metadata and stored as `scrypt` `passwordHash`. |
| Auto `'HOSPITAL_ADMIN'` assignment on staff creation | Removed from `StaffAdministrationRepository.ts`; role strictly equals mapped role (`roles: [mappedRole]`). |
| Uncached DB user `changePassword` failure | Updated `RealAuthService.changePassword` to query `getUserByEmailAsync` and hash/verify asynchronously with `verifyPasswordAsync` / `hashPasswordAsync`. |
| Dead `quick-session` HQ admin UI fallback | Removed unauthenticated `/api/v1/auth/quick-session` call from `PartnerAccessGovernanceCockpit.tsx`; backend continues to deny unauthenticated/privileged impersonation (`401`/`403`, verified by `QS-1`/`QS-2`). |
