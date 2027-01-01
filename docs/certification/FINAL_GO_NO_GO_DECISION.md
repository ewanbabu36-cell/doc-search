# DOCSEARCH — Pre-Pilot Readiness & Automated Verification Record

**Document Reference:** `DOCSEARCH-PREPILOT-2027-01`  
**Updated:** 2027-01-01  
**Status:** **`PRE-PILOT — NOT YET APPROVED FOR LIVE HOSPITAL CUTOVER`**

> [!WARNING]
> **Correction Notice:** An earlier draft of this file (dated `2026-11-19`) listed fictional placeholder signatories (`Dr. A. Ramanathan, PhD`, `Marcus Vance, CISSP, CEH`, `Dr. Shalini Deshmukh, MD`, `Priya Nair, DevOps Lead`) and overstated claims such as `"100% software verification"`. Those fabricated approvals and claims have been **removed**. No human medical, security, or SRE board has signed off this platform yet.

---

## 1. Evidence-Based Truth Summary (Current Branch: `audit/master-forensic-remediation`)

| Layer | Verified Status | Evidence Source |
| --- | --- | --- |
| **PostgreSQL 18 Schema & Migrations** | `594` tables, `80/80` migrations reconciled, `449+` `FORCE RLS` policies verified | `packages/database/migrations/meta/_journal.json`, `critical-empty-tables-rls.test.mjs` |
| **Encrypted DR Backup & Restore** | Automated DR test passed (`9 schemas, 594 tables, 42,824 rows`, `RTO 24.62s`) | `packages/database/test/dr-backup-restore.test.mjs` |
| **Builds, Typecheck, Lint, Audit** | `13/13` packages build & typecheck, ESLint `--max-warnings=0`, `pnpm audit --prod` = `0/0/0/0` | Verified in CI/local shell runs |
| **Fail-Closed External Gateways** | ABDM, NHCX, PM-JAY, GST IRP, Radiology AI, OCR, WhatsApp/SMS fail closed (`503` / `NOT_CONFIGURED`) without real creds | `tests/security/remediation-p0-p1-verification.test.mjs` |
| **Enterprise UI vs. Live API Parity** | `43` preview-only (`NO_API`) screens explicitly tagged `PREVIEW UI ONLY` — see [ENTERPRISE_UI_VS_REAL_AUDIT.md](./ENTERPRISE_UI_VS_REAL_AUDIT.md) | Forensic audit & code updates |
| **Live Hospital Production Proof** | **`0` live hospitals operated** | Pre-pilot |

---

## 2. Mandatory Gates Before Live Clinical Cutover

1. **External Credentials & Gateways:** Live NHA ABDM, NHCX, PM-JAY TMS, GST IRP/GSP, `GEMINI_API_KEY`, Meta WhatsApp, TRAI DLT SMS, Sentry/OTel, and TURN relay credentials.
2. **Infrastructure & Networking:** Managed HA PostgreSQL 18 / Redis 7, secret manager injection, PR merge to `main`, and live Cloudflare Tunnel connector (`docsearch.dpdns.org` Error `1033`).
3. **Physical Hardware & On-Site UAT:** Serial/LAN cabling for lab analyzers (Sysmex/Roche), CT/MRI DICOM AE Title pairing, thermal/barcode printers, and RD biometric scanners.
4. **Independent Human Sign-Off (Pending):** Named Hospital Medical Superintendent, DPO/Compliance Counsel, Lead Security Auditor, and SRE Owner after a **7-day parallel shadow pilot**.

---

## 3. Formal Human Sign-Off Register

| Role | Named Authority | Status | Date |
| --- | --- | :---: | :---: |
| **Principal Architect / Engineering Lead** | *PENDING* | `PENDING` | — |
| **Independent Security Auditor (External)** | *PENDING* | `PENDING` | — |
| **Chief Medical Officer / Medical Superintendent** | *PENDING* | `PENDING` | — |
| **Data Protection Officer (DPDP Act)** | *PENDING* | `PENDING` | — |
| **Site Reliability Engineering Lead** | *PENDING* | `PENDING` | — |
