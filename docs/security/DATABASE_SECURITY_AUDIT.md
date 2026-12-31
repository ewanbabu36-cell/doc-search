# DOC SEARCH — Database Security Audit

**Database Engine Audited:** PostgreSQL 18.4 (`docsearch` on `127.0.0.1:5432`)
**Runtime Application Role:** `docsearch_app` (`rolsuper = false`, `rolbypassrls = false`)

---

## 1. Schema, Role Privilege & Row-Level Security (RLS) Posture

Direct inspection of live PostgreSQL 18.4 catalogs confirmed:

| Catalog Metric | Measured Value | Security Posture |
|---|---|---|
| **Non-System Schemas** | `7` | `billing`, `clinical`, `company`, `core`, `drizzle`, `pharmacy`, `public` |
| **Base Tables (`relkind='r'`)** | `586` | Authoritative relational schema |
| **RLS Enabled & Forced Tables** | `449 / 449` tenant-scoped tables | Every table carrying `tenant_id` has both `ROW LEVEL SECURITY` enabled AND `FORCE ROW LEVEL SECURITY` (`tenantIdTablesWithoutRls = []`) |
| **Active RLS Policies (`pg_policies`)** | `470` | Tenant & branch isolation policies active on `SELECT`, `INSERT`, `UPDATE`, and `DELETE` (`WITH CHECK`) |
| **Foreign Key Constraints** | `1,091` | Referential integrity enforced across schemas (`0` unindexed FKs confirmed in Phase 2 & Phase 3 suites) |
| **Indexes** | `2,862` | Verified index scan execution (`idx_patients_tenant_id`, FK hash joins) |
| **Migration SQL Files** | `125` | `packages/database/migrations` (Note: only `1` rollback script currently exists: `rollbacks/0069_rollback_rls_hardening.sql`) |

---

## 2. Database Access Control & Cryptographic Context Integrity

1. **Least-Privilege Application Role:**
   - `docsearch_app` connects with `rolsuper = false` and `rolbypassrls = false` (verified in `adversarial-two-tenant-rls.test.mjs`, `sec-rls-unforgeable-spoofing.test.mjs`, and `phase3-master-database-remediation.test.mjs`).
   - `docsearch_app` is explicitly denied access to `core.context_secrets` (`SEC-002` `1.4ms` pass), denied calling `core.rotate_context_secret` (`SEC-002` `3.6ms` pass), and denied `TRUNCATE` on `core.audit_events` (`SEC-003` `7.1ms` pass).
2. **Unforgeable Transaction Context (`withSecurityContext`):**
   - Attempting `SET LOCAL app.is_super_admin = true` or unsigned `app.current_tenant_id` GUC spoofing via `docsearch_app` is rejected by PostgreSQL trigger/function guards (`sec-rls-unforgeable-spoofing.test.mjs` `8/8` pass).
   - Dynamic HMAC-signed context verification rejects compromised/legacy static context secrets (`P0-01` negative test).
   - Missing or unsigned tenant context returns `0` rows fail-closed across isolated tables.
3. **Production Fail-Closed Pg-Mem Policy:**
   - `p0-production-security-audit.mjs` (`TEST [4]`) verifies that `packages/database/src/client.ts` fails closed (`FATAL_DATABASE_ERROR`) when `NODE_ENV=production` / `staging` / `STRICT_POSTGRES=true` if native PostgreSQL is unavailable — embedded `pg-mem` is never permitted in production.

---

## 3. Remediations Implemented Affecting Database Security

| Finding | Remediation |
|---|---|
| `patient-mobile.routes.ts` static ABHA facility response | Replaced static mock array with parameterized `db.execute(sql\`...\`)` joining `clinical.encounters`, `clinical.operational_organizations`, `clinical.operational_partners`, `clinical.investigation_orders`, and `clinical.pharmacy_prescriptions`. Fixed initial table-name defect during post-edit testing. |
| Plaintext passwords stored in JSON metadata (`StaffAdministrationRepository.ts`, `partner.routes.ts`) | Removed plaintext `password` and `temporaryPassword` fields before saving `operational_staff.metadata`, `doctor_profiles.metadata`, and `partner_profiles.metadata`; stored salted `$scrypt$` `passwordHash` only. |
| Tracked plaintext PgBouncer credential file (`deploy/pgbouncer/userlist.txt`) | Untracked & removed plaintext credential file from Git index and disk, replaced with placeholder [userlist.txt.example](file:///D:/DOC%20SEARCH/deploy/pgbouncer/userlist.txt.example), and added `.gitignore` rule. |

---

## 4. Connection Pool, Encryption & Backup Verification

- **AES-256-GCM Backups At Rest:** Verified via `packages/database/test/encryption-at-rest.test.mjs` (`4/4` pass — 256-bit key, AEAD decryption check, ciphertext tamper detection, auth-tag tamper detection) AND live daemon output (`docsearch-backup-2026-12-07T04-16-02-431Z.enc` — 585 tables discovered, 1,268 rows extracted, 130.6 KB compressed, AEAD dry-run passed).
- **DB Pool Profiling (`phase6-db-pool-audit.mjs`):** Exited `0` with `0` connection leaks across 1,000 consecutive operations; indexed patient lookup (`6.78ms`), RLS transaction scan (`8.37ms`), and plan entitlements FK join (`1.17ms`). (Note: pool contention counters reported `0ms`/`undefined` where embedded mock pool ran in standalone script mode; PostgreSQL query timings reflect real SQL execution).
- **Schema Rollback Gap (Operational Observation):** While 125 SQL migration files exist and migration integrity tests (`3/3` pass) verify `_journal.json` parity, only 1 automated down/rollback SQL script (`0069`) is currently present in `packages/database/migrations/rollbacks/`.
