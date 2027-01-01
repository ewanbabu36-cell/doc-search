# DOCSEARCH — Pilot Readiness Status Note (Not a Formal Certification)

**Document Reference:** `DOCSEARCH-STATUS-2027-01`  
**Updated:** 2027-01-01  
**Verdict:** **`PRE-PILOT (NOT CERTIFIED FOR LIVE HOSPITAL OPERATIONS)`**

> [!IMPORTANT]
> **Correction Notice:** Previous placeholder text listing fictional signatories (`Dr. A. Ramanathan, PhD`, `Marcus Vance, CISSP, CEH`, `Dr. Shalini Deshmukh, MD`, `Priya Nair, DevOps Lead`) and `"100% COMPLETE & VERIFIED"` claims has been removed. Automated tests validate code/database invariants only — they are **not** an independent third-party ISO 27001, SOC 2, NABH Digital, or CDSCO certification.

---

## Current Real Status

- **Software & Database Foundation:** Strong (`PostgreSQL 18`, `594` tables, `80/80` migrations, `FORCE RLS`, MFA/RBAC/CSRF/Zod, `0` prod CVEs, fail-closed external adapters).
- **UI Reality:** Core hospital flows (OPD, Billing, Lab, Radiology, OT, IPD Beds, GST, TPA, 3-Way PO Matching, Clinical Order Sets, Public Doctor Directory) connect to backend APIs; `43` secondary enterprise/command views remain **preview-only (`PREVIEW UI ONLY` banner active)** with static sample fixtures.
- **Live Clinical Operations:** `0` hospitals live; awaiting live credentials, Cloudflare tunnel, cloud HA infra, on-site analyzer/PACS cabling, DPDP/CDSCO/NABH legal review, and a 7-day shadow pilot.

See [FINAL_GO_NO_GO_DECISION.md](./FINAL_GO_NO_GO_DECISION.md) and [ENTERPRISE_UI_VS_REAL_AUDIT.md](./ENTERPRISE_UI_VS_REAL_AUDIT.md) for the exact gap ledger and pending human sign-off register.
