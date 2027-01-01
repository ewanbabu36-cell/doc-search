# DOC SEARCH — Goal vs. Reality Forensic Audit & AI-Era Market Leadership Plan

**Audit Date:** 2027-01-01  
**Baseline Git Commit:** `9078420` (`audit/master-forensic-remediation`, clean working tree prior to this report)  
**Audit Scope:** Read-only forensic inspection across `apps/*`, `packages/*`, `scripts/*`, `k8s/*`, `infra/*`, `deploy/*`, `.github/workflows/*`, and PostgreSQL 18.4 live census (**zero source code modified**).  
**Core Invariants Preserved:** `FREE_PLATFORM_MODE=true` (100% Free, Subscription-Less Mode for verified partners), hospital-to-patient billing, KYC gate, RBAC/SoD, RFC 6238 TOTP MFA, HMAC-signed PostgreSQL 18 RLS (`FORCE ROW LEVEL SECURITY`).

> [!IMPORTANT]
> **Evidence Policy:** Every status tag below is grounded in direct file inspection, line references, database census counts, and package manifests. Percentages are mathematically derived from the **52 audited modules** in Section 2—not guessed. Where an external claim or competitor capability cannot be verified inside this repository, it is explicitly labeled as qualitative public positioning or assumption.

---

## 1. Executive Scoreboard (Goal vs. Reality)

### 1.1 Portfolio-Wide Truth Breakdown (52 Audited Modules)

| Truth Tier | Count | % of 52 Modules | Definition |
| --- | :---: | :---: | --- |
| **`LIVE & VERIFIED`** | **12** | **23.1%** | Real PostgreSQL 18 persistence, RBAC/RLS enforced, end-to-end logic verified in code/DB/tests. |
| **`BUILT — NEEDS EXTERNAL CREDS / HARDWARE`** | **6** | **11.5%** | Real integration/driver/infra code present; blocked only on live credentials, physical hardware, or cloud ops. |
| **`PARTIAL / SHALLOW`** | **25** | **48.1%** | Backend route/service or schema exists, **but** UI bypasses API, data tables are empty, defaults swallow errors, or state sits in memory. |
| **`MOCK / STATIC / DEMO`** | **7** | **13.5%** | Hardcoded responses, deterministic math pretending to be live AI/gateway approval, or static arrays with zero DB persistence. |
| **`MISSING`** | **2** | **3.8%** | Not built yet (`partner-platform` native `android/`/`ios/` builds; APM/OTel/Sentry observability stack). |
| **Total Audited Modules** | **52** | **100.0%** | **Sum Verified:** `12 + 6 + 25 + 7 + 2 = 52` |

### 1.2 Three Honest Progress Numbers (Never Confuse These)

| Lens | Score | Calculation | Plain-English Meaning |
| --- | :---: | --- | --- |
| **Code / UI / Schema Surface Exists** | **96.2%** | `50 / 52` | Routes, schemas, or UI screens exist—explains why shallow reviews overestimate readiness. |
| **Verified Real DB-Backed (incl. external-cred-gated rails)** | **34.6%** | `(12 + 6) / 52` *(strictly `LIVE & VERIFIED` = **23.1%**)* | Core foundation that behaves honestly without mock clinical/gateway outputs. |
| **Hospital Production-Operated** | **0.0%** | `0 / 52` | Pre-pilot: zero hospitals live with real patient load, live ABDM/NHCX/GST credentials, hardware sign-off, or 7-day shadow run. |

### 1.3 Pillar-by-Pillar Scoreboard

| Pillar | Total | `LIVE & VERIFIED` | `NEEDS CREDS / HW` | `PARTIAL / SHALLOW` | `MOCK / STATIC / DEMO` | `MISSING` | Verified % (`Live + Ext`) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1. Hospital Core (OPD/IPD/ICU/OT/Blood/Dietary/NABH/MRD) | 10 | 1 | 0 | 9 | 0 | 0 | 10.0% |
| 2. Diagnostics & Imaging (LIMS, Analyzers, RIS, PACS) | 4 | 2 | 1 | 1 | 0 | 0 | 75.0% |
| 3. Pharmacy & Supply Chain (POS, H1, Jan Aushadhi, PO) | 5 | 0 | 0 | 4 | 1 | 0 | 0.0% |
| 4. Revenue Cycle & Patient Billing (Ledger, GST, TPA, NHCX, PM-JAY) | 6 | 1 | 1 | 1 | 3 | 0 | 33.3% |
| 5. Patient Experience (Aarogya360, ABDM, OCR, Telemed) | 7 | 2 | 2 | 2 | 1 | 0 | 57.1% |
| 6. HQ Governance & Growth (Free Mode, KYC, Comms, Apps) | 5 | 2 | 1 | 1 | 0 | 1 | 60.0% |
| 7. AI Capabilities (Orchestrator, Scribe, Rad AI, Ewan, CDSS) | 8 | 1 | 0 | 5 | 2 | 0 | 12.5% |
| 8. Security, Reliability & Ops (RLS, Auth, DR, Sync, IaC, APM) | 7 | 3 | 1 | 2 | 0 | 1 | 57.1% |
| **Total** | **52** | **12** | **6** | **25** | **7** | **2** | **34.6%** |

### 1.4 Verified Repository & PostgreSQL 18.4 Hard Metrics

| Metric | Measured Value | Evidence Source |
| --- | --- | --- |
| **PostgreSQL 18.4 Base Tables** | **586** (`clinical: 346`, `company: 138`, `core: 35`, `public: 65`, `pharmacy: 1`, `drizzle: 1`) | Live DB census (`audit_db_gaps.mjs`) |
| **Populated vs. Empty Tables** | **300 non-empty** / **286 empty (48.8%)** (`clinical: 162`, `company: 102`, `core: 15`, etc.) | Live DB census |
| **Row-Level Security (`FORCE RLS`)** | **449 enabled / 449 forced**; `136` non-RLS tables have **`0`** `tenant_id` columns | Live DB census |
| **Foreign Keys** | **1,091** | Live DB census |
| **Migration Journal vs. DB Ledger** | **`79` SQL files / `79` journal entries** (`0069`–`0078` verified) vs. **`75` rows** in `drizzle.__drizzle_migrations` *(4-row gap requires PG check)* | [meta/_journal.json](file:///d:/DOC%20SEARCH/packages/database/migrations/meta/_journal.json) + DB census |
| **Key Populated Table Counts** | `core.audit_events` (`18,585`), `company.partner_configuration_versions` (`15,583`), `company.partner_capabilities` (`1,478`), `clinical.operational_departments` (`558`), `clinical.medication_catalog` (`528`), `core.sessions` (`371`), `clinical.investigation_results` (`202`), `core.outbox_jobs` (`193`), `core.tenants` (`187`), `clinical.pharmacy_stock_movements` (`174`), `core.users` (`159`), `core.platform_settings` (`140`), `clinical.investigation_catalog` (`134`), `clinical.billing_financial_transactions` (`130`), `clinical.patients` (`125`), `clinical.billing_invoice_items` (`119`), `clinical.encounters` (`92`) | Live DB census |
| **Empty Critical Domain Tables** | `biomedical_waste_logs`, `blood_bank_audit_events`, `blood_discard_records`, `blood_donor_screenings`, `blood_quality_checks`, `13` `dietary_*` tables, `emergency_mlc_cases`, `hai_device_day_logs`, `hai_surveillance_records`, `hospital_surge_events`, `iot_connected_devices`, `5` `ot_*` tables, `patient_consents`, `6` `radiology_*` tables, `5` `surgery_*`/`surgical_*` tables | Live DB census |
| **Backend Codebase** | **`112` route files** (`60` partner, `32` company, `3` patient, `1` public, `5` root + nested), **`149` services**, **`50` repositories**, **`156` `.test.mjs` files** | Repo census |
| **Frontend Codebase** | `partner-platform`: `1,033` files (`usesApi=113`, `lsNoApi=40`, `sampleConsts=42`, `simText=88`); `company-platform`: `402` files (`usesApi=59`, `lsNoApi=20`, `sampleConsts=52`, `simText=48`); `patient-app`: `34` files (`usesApi=9`); `landing-page`: `17` files (`usesApi=6`) | Forensic scan (`forensic_8_pillars.txt`) |
| **Installed AI / ML / Obs SDKs** | **`0`** (`openai`, `@anthropic-ai/sdk`, `@google/genai`, `langchain`, `onnxruntime`, `tesseract.js`, `@sentry/*`, `@opentelemetry/*`, `prom-client` all **absent** in all `package.json` files) | Direct `package.json` scan |
| **Native Mobile Projects (Capacitor 6)** | `patient-app`: `android/` ✅, `ios/` ✅ (`@capacitor/*@^6.x`); `partner-platform`: `capacitor.config.ts` ✅, **`android/` ❌, `ios/` ❌** | Direct FS & `package.json` scan |
| **IaC / CI / Deployment Files** | `6` GitHub workflows (`ci`, `deploy`, `docker-publish`, `e2e`, `release`, `security`), `12` `k8s/*.yaml`, `25` `infra/*.tf`, `6` `deploy/*` scripts/configs | Direct FS scan |
| **Supply Chain CVEs (Prod)** | `0/0/0/0` (`drizzle-orm 0.45.4`, `zod 4.6.7`, Node 22 LTS) | [PRODUCTION_READINESS_FINAL_AUDIT.md](file:///d:/DOC%20SEARCH/docs/certification/PRODUCTION_READINESS_FINAL_AUDIT.md#L11-L26) |

---

## 2. Module-by-Module Reality Matrix (All 8 Pillars, 52 Modules)

### Pillar 1 — Hospital Core

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 1 | **OPD / Encounter / Consultation Workflow** | `LIVE & VERIFIED` | `clinical-workflow.routes.ts` & `ClinicalWorkflowRepository.ts`; `clinical.patients=125`, `clinical.encounters=92`, `clinical.operational_departments=558`; Drizzle `23505` idempotency fix verified. |
| 2 | **IPD Bed Board & Admission Management** | `PARTIAL / SHALLOW` | Backend [inpatient-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/inpatient-management.routes.ts) (`420L`, `svc/repo=true`), **but** UI [InpatientBedManagementBoard.tsx](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/clinical/InpatientBedManagementBoard.tsx#L38-L135) (`531L`) has **`hasApi: false`** and initializes hardcoded `DEFAULT_BEDS` (`Rajesh Mehra`, `Sunil Gavaskar`, `Ananya Gupta`). |
| 3 | **Nursing eMAR & Bedside Concierge** | `PARTIAL / SHALLOW` | [bedside-concierge.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/bedside-concierge.routes.ts) (`257L`, `directDb=true`); UI `Bedside5RightsEmarScannerView.tsx` flagged with `SAMPLE` constants in forensic scan. |
| 4 | **Smart ICU & Bedside Telemetry (NEWS2)** | `PARTIAL / SHALLOW` | [smart-icu.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/smart-icu.routes.ts#L19-L97) computes genuine **NEWS2** score, **but** silently defaults missing vitals (`hr=84`, `sbp=120`, `rr=18`, `spo2=98`, `temp=37.0`, `bed='ICU-BED-04'`, `name='Gurdeep Singh'`) and only logs warnings on DB insert failure. |
| 5 | **Emergency / Trauma / MLC** | `PARTIAL / SHALLOW` | [emergency-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/emergency-management.routes.ts) (`410L`, `directDb=true`, `sim/demo=true`), **but** contains hardcoded `'Virender Sehwag'` / `'Dr. Kapoor'` / `'Sister Mini'`, `CATCH_FALLBACK:6`, and `emergency_mlc_cases = 0` rows. |
| 6 | **Operation Theatre (OT) & WHO Checklist** | `PARTIAL / SHALLOW` | Backend [ot-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ot-management.routes.ts) (`171L`) + [ot-safety-sentinel.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ot-safety-sentinel.routes.ts) (`254L`, `directDb=true`), **but** `5` `ot_*` & `5` `surgery_*` tables = **`0` rows**, and UI [OperationTheatreManagerView.tsx](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/clinical/OperationTheatreManagerView.tsx#L28-L96) (`440L`) has **`hasApi: false`** (`DEFAULT_CASES`). |
| 7 | **Blood Bank & Cross-Match Safety** | `PARTIAL / SHALLOW` | Backend [blood-bank-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/blood-bank-management.routes.ts) (`302L`) + [blood-bank-sentinel.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/blood-bank-sentinel.routes.ts) (`219L`, `directDb=true`), **but** `blood_bank_audit_events`, `blood_donor_screenings`, `blood_quality_checks`, `blood_discard_records` = **`0` rows**. |
| 8 | **Dietary & Kitchen Operations** | `PARTIAL / SHALLOW` | [dietary.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/dietary.routes.ts) (`270L`, `svc/repo=true`), **but** `13` `dietary_*` tables = **`0` rows** in live DB census. |
| 9 | **Quality, NABH, HAI & Biomedical Waste (BMW)** | `PARTIAL / SHALLOW` | [quality-infection.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/quality-infection.routes.ts) (`300L`, `svc/repo=true`), **but** `hai_surveillance_records`, `hai_device_day_logs`, and `biomedical_waste_logs` = **`0` rows**. |
| 10 | **MRD & Bed Turnaround** | `PARTIAL / SHALLOW` | [mrd-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/mrd-management.routes.ts) (`158L`) + [bed-turnaround.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/bed-turnaround.routes.ts) (`233L`, `directDb=true`); `patient_consents = 0` rows in live DB census. |

### Pillar 2 — Diagnostics & Imaging

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 11 | **Pathology LIMS & Order-Result Lifecycle** | `LIVE & VERIFIED` | [lab-diagnostics.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/lab-diagnostics.routes.ts) (`974L`, `svc/repo=true`); `clinical.investigation_catalog = 134`, `clinical.investigation_results = 202`. |
| 12 | **Analyzer Bridges (ASTM E1381/E1394 & HL7 MLLP)** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | [SerialAnalyzerDriverService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/hardware/SerialAnalyzerDriverService.ts#L1-L120) (`711L`: real COM/TTY discovery, TCP-Serial listener, ASTM checksum framing, HL7 OBX + panic detection) + [docsearch-hardware-agent.mjs](file:///d:/DOC%20SEARCH/scripts/docsearch-hardware-agent.mjs#L1-L140) (`851L`, `127.0.0.1:18080`, RD Service `11100` probe, RSA DSC vault). Awaits on-site analyzer/RD-Service testing. |
| 13 | **Radiology RIS & Workflow Repository** | `LIVE & VERIFIED` | [radiology.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology.routes.ts) (`504L`), `RadiologyRepository.ts` (`883L`), `RadiologyService.ts` (`1,802L`); silent PG `23503`/`42501` swallowing removed in production. |
| 14 | **PACS DICOMweb & C-STORE Server** | `PARTIAL / SHALLOW` | [docsearch-pacs-server.mjs](file:///d:/DOC%20SEARCH/scripts/docsearch-pacs-server.mjs#L1-L140) (`827L`: real DICOM C-STORE/C-ECHO TCP on `11112`, WADO/QIDO/STOW REST on `8042`, pure-JS PNG encoder), **but** stores study index in local JSON (`data/pacs-storage/pacs-index.json`) rather than PostgreSQL + S3/object storage, and `6` `radiology_*` tables = `0` rows. |

### Pillar 3 — Pharmacy & Supply Chain

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 15 | **Pharmacy Retail/Wholesale POS & FEFO Ledger** | `PARTIAL / SHALLOW` | [pharmacy-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/pharmacy-management.routes.ts) (`1,096L`, `directDb=true`, `sim/demo=true`), `clinical.medication_catalog = 528`, `clinical.pharmacy_stock_movements = 174`; [pharmacy-pos-sentinel.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/pharmacy-pos-sentinel.routes.ts) (`399L`, `sim/demo=true`). Needs line-by-line removal of demo fallbacks before live billing. |
| 16 | **Schedule H/H1 Register & Safety Checks** | `PARTIAL / SHALLOW` | Pharmacy DB ledger exists (`medication_catalog`, `pharmacy_stock_movements`), **but** regulatory compliance export & drug-allergy/renal-dose interlock were not independently verified end-to-end with Schedule H1 records in this pass. |
| 17 | **Generic / Jan Aushadhi Substitution** | `PARTIAL / SHALLOW` | [generic-arbitrage.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/generic-arbitrage.routes.ts#L20-L97) queries `jan_aushadhi_catalog`, **but** swallows DB errors (`catch {}`) and invents fallback `brandPrice = 150`, `genPrice = Math.round(brandPrice * 0.3)` (`70%` fabricated savings) on unmatched drugs. |
| 18 | **Procurement & Vendor Supply Chain** | `PARTIAL / SHALLOW` | [procurement.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/procurement.routes.ts) (`423L`) + [supply-chain.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/supply-chain.routes.ts) (`460L`, `svc/repo=true`); not exercised end-to-end with vendor PO-to-GRN-to-invoice audit in live run. |
| 19 | **PO 3-Way Matching & Automated ROP** | `MOCK / STATIC / DEMO` | [ThreeWayPoMatchingService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/supply-chain/ThreeWayPoMatchingService.ts#L60-L157) stores hardcoded in-memory array (`DISC-001` Cipla, `DISC-002` BD, `DISC-003` Sun Pharma, `DISC-004` Abbott)—**zero DB persistence**. |

### Pillar 4 — Revenue Cycle & Patient Billing

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 20 | **Hospital-to-Patient Billing & Cash Ledger** | `LIVE & VERIFIED` | [billing-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/billing-management.routes.ts) (`2,238L`, `directDb=true`), `BillingManagementRepository.ts` (`2,777L`, `dbW=33`), `clinical.billing_financial_transactions = 130`, `clinical.billing_invoice_items = 119`; Drizzle `err.cause` `23505` idempotency verified (`50->1`, `3->1`). *(Minor hygiene: `sim/demo=true` flag in route scan warrants cleanup of any test branch.)* |
| 21 | **Payment Webhooks (Razorpay / PayU / UPI Soundbox)** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | [billing-webhook.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/billing-webhook.routes.ts#L1-L100) (`209L`): fail-closed HMAC signature verification + Zod envelope validation + duplicate idempotency handling. Awaits live merchant/Soundbox credentials. |
| 22 | **GST E-Invoicing (IRN / Signed QR / GSTR-1)** | `MOCK / STATIC / DEMO` | [gst-einvoice-engine.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/billing/gst-einvoice-engine.ts#L100-L155) computes SHA-256 IRN locally + `// NIC Mock Acknowledgment Number` (no GSP/IRP HTTP call). UI [GstEInvoicingReconcilerView.tsx](file:///d:/DOC%20SEARCH/apps/company-platform/src/components/billing/GstEInvoicingReconcilerView.tsx#L18-L80) has `hasApi: false` and creates `fakeIrn` via `Math.random()`. *(Correctly displays sandbox warning badge.)* |
| 23 | **Insurance / TPA Rules & Pre-Submission Audit** | `PARTIAL / SHALLOW` | Backend [insurance-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/insurance-management.routes.ts) (`247L`) + deterministic [ai-claim-adjudication-engine.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/claims/ai-claim-adjudication-engine.ts#L1-L160) (`390L`: genuine IRDAI List 1 & GIPSA room-rent proportionality rule engine), **but** `TpaInsuranceClaimsSettlementView.tsx` (`213L`) has **`hasApi: false`**. |
| 24 | **NHCX Cashless Gateway** | `MOCK / STATIC / DEMO` | [nhcx-insurance.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/nhcx-insurance.routes.ts#L47-L105) gates prod `503` if `HCX_AUTH_TOKEN`/`ABDM_CLIENT_ID` unset, **but** handler simulates approval locally (`approvedAmount = Math.round(estAmount * 0.92)`), static `10%` co-pay, defaults `'Rajiv Malhotra'`/`'Star Health'`, and returns `'Approved in 42 seconds'`—**zero live NHCX FHIR API call**. |
| 25 | **PM-JAY (Ayushman Bharat) Integration** | `MOCK / STATIC / DEMO` | [pmjay-scheme.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/pmjay-scheme.routes.ts#L62-L97) beneficiary verify returns hardcoded **`'Chhote Lal'`**, `'PMJAY-DEL-992144'`, `500000.00`, `'AADHAAR_IRIS_VERIFIED'`—**zero TMS HTTP call**. *(Only HBP catalog lookup queries `pmjay_hbp_packages` PG table.)* |

### Pillar 5 — Patient Experience (Aarogya360)

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 26 | **Aarogya360 PWA & Native Android/iOS Shell** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | `apps/patient-app` includes `android/`, `ios/`, and Capacitor 6 plugins (`camera`, `haptics`, `local-notifications`, `network`, `splash-screen`, `status-bar`). Awaits Firebase config, signing keys, and physical device QA. |
| 27 | **Public Booking & Queue Token Flow** | `LIVE & VERIFIED` | [public-booking.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/public/public-booking.routes.ts) (`513L`, `directDb=true`, `dbW=4`), rate-limited `20/min`, `crypto.randomInt` tokens. |
| 28 | **ABDM M1–M3 / ABHA & FHIR Consent Bundles** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | [abdm.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/abdm.routes.ts) (`399L`), [AbdmGatewayService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/AbdmGatewayService.ts#L121-L160) (`932L`), [AbdmEvidenceEngine.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/compliance/AbdmEvidenceEngine.ts) (`572L`, `db=true`, `net=true`, `sim/fallback=false`), [NhaAbdmClient.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/NhaAbdmClient.ts#L100-L150) (`268L`). **Defects to fix before prod:** `'X-CM-ID': 'sbx'` hardcoded in `NhaAbdmClient.ts`; `AbdmGatewayService.ts` silently falls back to `CERTIFIED_SANDBOX_SIMULATOR` + `Math.random()` IDs even on live error. |
| 29 | **Parchi / Prescription OCR Scanner** | `MOCK / STATIC / DEMO` | `apps/api-gateway/src/routes/patient/patient-mobile.routes.ts:1932` returns hardcoded `'Dr. Alok Sharma, MD'` and static Paracetamol/Azithromycin/Pantoprazole list (`confidenceScore: 0.96`); zero OCR/vision SDK installed. |
| 30 | **Chronic Refills & Medication Dose Tracker** | `PARTIAL / SHALLOW` | [chronic-refill.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/patient/chronic-refill.routes.ts) (`118L`, `svc/repo=true`), **but** `patient-mobile.routes.ts` keeps `doseLogMap` in memory (`MAP:1`). |
| 31 | **Doctor Reels & Patient Discovery** | `LIVE & VERIFIED` | [doctor-reels.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/patient/doctor-reels.routes.ts) (`372L`, `directDb=true`), `doctor-reels-data.ts` (`hasApi: true`), reel report endpoint rate-limited `10/min`. |
| 32 | **Telemedicine Video Consult (WebRTC)** | `PARTIAL / SHALLOW` | [telemedicine-signaling.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/telemedicine-signaling.routes.ts#L38-L107) (`260L`): in-memory `Map` signaling buffer pre-seeded with `'TELE-2026-9042'` (no DB/Redis pub-sub). Client [telemedicine-webrtc-client.ts](file:///d:/DOC%20SEARCH/apps/patient-app/src/services/telemedicine-webrtc-client.ts#L70-L187) (`205L`): `800ms` HTTP polling, **no TURN/STUN config** (breaks across hospital NATs), procedural `canvas.captureStream(30)` fallback. |

### Pillar 6 — HQ Governance & Growth

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 33 | **100% Free, Subscription-Less Mode** | `LIVE & VERIFIED` | `FREE_PLATFORM_MODE=true` + `core.platform_settings = 140`; UI aligned in `PartnerPlatformShell.tsx` and `PartnerAccountPlanView.tsx` (zero paywalls or expiry lockouts for verified partners). |
| 34 | **KYC Gate, Partner Access & Kill-Switches** | `LIVE & VERIFIED` | [partner-access-control.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/company/partner-access-control.routes.ts) (`1,272L`, `directDb=true`), `company.partner_capabilities = 1,478`, `company.partner_configuration_versions = 15,583`, GSTIN Luhn Mod-36 validator in [document-ai-verifier.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/compliance/document-ai-verifier.ts#L45-L90). |
| 35 | **HQ Risk, AI Governance & License Controls** | `PARTIAL / SHALLOW` | Backend [risk-management.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/company/risk-management.routes.ts) (`150L`), [ai-governance.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/company/ai-governance.routes.ts) (`214L`), [license-governance.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/company/license-governance.routes.ts) (`359L`); **but** `company-platform` scan shows `52` files with `sampleConsts` & `20` `lsNoApi`. |
| 36 | **Communication Providers (WhatsApp/SMS/Email/Push)** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | `MetaWhatsAppClient.ts` (`180L`), `WhatsAppCloudApiService.ts` (`205L`), `FirebaseIntegrationService.ts` (`513L`), `GmailMailerService.ts` (`441L`), `TelegramBotService.ts`, `notification-dispatch.service.ts` (Gupshup/MSG91/Twilio). All fall back to `SIMULATED` on missing creds. |
| 37 | **Partner Platform Native Mobile Apps** | `MISSING` | `apps/partner-platform/capacitor.config.ts` exists, **but** `android/` and `ios/` directories do not exist (`false`). |

### Pillar 7 — AI Capabilities Already Present

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 38 | **AI Core Orchestrator & 9-Gate Permission Firewall** | `PARTIAL / SHALLOW` | [ai-core.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/ai/ai-core.ts#L1-L200) (`410L`) has strong 9-Gate firewall + SHA-256 audit hash chaining, **but** [provider-interface.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/ai/provider-interface.ts#L9-L68) defaults to `DeterministicMedicalReferenceProvider` returning hardcoded JSON (`Stage B Heart Failure (HFpEF)`, `news2Score: 7`). |
| 39 | **Ambient Clinical Scribe (STT + SOAP)** | `PARTIAL / SHALLOW` | **Three disconnected layers:** (a) [ai-scribe.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ai-scribe.routes.ts#L29-L125) is regex-only (`confidenceScore: 0.982`, though safely sets `requiresClinicianVerification: true`); (b) [AiScribeExtractionService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/AiScribeExtractionService.ts#L211-L327) **does** call `gemini-1.5-flash` *(legacy model tag)* or `gpt-4o-mini` via `fetch` if keys set, silently falling back to regex `INDIAN_FORMULARY_RULES`; (c) [whisper-stt-provider.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/ai/voice/whisper-stt-provider.ts#L1-L160) (`603L`) wraps local Python Whisper with zero-retention audio cleanup—unverified on live GPU/CPU host. |
| 40 | **Radiology / ECG Computer Vision AI** | `MOCK / STATIC / DEMO` | [radiology-ai.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology-ai.routes.ts#L47-L94): **ZERO CV model.** Pure `if (modality === 'CR') / else if ('CT') / else` returning static **`Tension Pneumothorax` `98.7%`**, **`Right Subdural Hematoma` `97.4%`**, **`STEMI` `99.1%`**, static `boundingBox`, and default `'Rameshwar Dayal'`. **P0 Clinical Safety Hazard.** |
| 41 | **Ewan Assistant (Staff Trainer / Ops Copilot)** | `LIVE & VERIFIED` | [EwanAssistantService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/ai/EwanAssistantService.ts#L1-L120) (`1,488L`): genuine DB queries across encounters, lab/radiology orders, pharmacy, billing, plans & licenses with HQ RBAC guards. *(Security catch: L85 has hardcoded fallback HMAC secret `'docsearch_b2b_renewal_hmac_secret_2026'`—must fail closed!)* |
| 42 | **AI Clinical Copilot & Super Brain** | `PARTIAL / SHALLOW` | [ai-clinical-copilot.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ai-clinical-copilot.routes.ts) (`311L`, `AiClinicalCopilotRepository` `dbR=29/dbW=9`) + [ewan-super-brain.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ewan-super-brain.routes.ts) (`670L`, `directDb=true`); zero LLM SDK dependencies installed. |
| 43 | **Sepsis / Deterioration Sentinel (qSOFA / PEWS)** | `PARTIAL / SHALLOW` | [clinical-sentinel.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/clinical-sentinel.routes.ts#L1-L44) + [SepsisDeteriorationSentinelService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/clinical/SepsisDeteriorationSentinelService.ts#L56-L160) (`270L`): strong physiological boundary checks + qSOFA/PEWS + 1-Hr bundle, **but** no DB persistence of scores or escalations inside service. |
| 44 | **Antibiogram CDSS (WHO AWaRe)** | `MOCK / STATIC / DEMO` | [AntibiogramCdssService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/clinical/AntibiogramCdssService.ts#L42-L100) (`187L`): in-memory `Map` seeded with static `default-facility` (`DocSearch Regional Apex Hospital`, `1,420` isolates)—no tenant microbiology DB ingestion. |
| 45 | **AI Claim Scrubbing & KYC Document Screener** | `PARTIAL / SHALLOW` | [ai-claim-adjudication-engine.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/claims/ai-claim-adjudication-engine.ts#L1-L160) (`390L`) and [document-ai-verifier.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/compliance/document-ai-verifier.ts#L1-L160) (`335L`) are **genuine deterministic rule/checksum engines**—useful guardrails, but NOT ML/OCR document AI as their names imply. |

### Pillar 8 — Security, Reliability & Operations

| # | Module | Status Tag | Evidence (File Paths, Line Numbers, DB State) |
| :-: | --- | --- | --- |
| 46 | **PostgreSQL 18 Multi-Tenant RLS & Audit Integrity** | `LIVE & VERIFIED` | `586` tables, `449/449` `FORCE RLS`, `0` tenant tables missing RLS, `1,091` FKs, `18,585` immutable audit events, `docsearch_app` (`NOSUPERUSER`, `NOBYPASSRLS`). *(Note: investigate `79` journal vs `75` DB migration ledger rows.)* |
| 47 | **Auth, TOTP MFA, CSRF, Rate Limiting & Zod** | `LIVE & VERIFIED` | Commits `5729441`–`9078420`: `112/112` route modules Zod/proto-pollution guarded, `94`-file / `215`-call `secureFetch()`, RFC 6238 TOTP MFA, SSRF guard, magic-byte uploads, `0` prod CVEs. |
| 48 | **Encrypted DR Backup & Restore** | `LIVE & VERIFIED` | `dr-backup-engine.mjs`: restored `9 schemas, 586 tables, 42,792 rows` in `22.94s` (`RTO 42.48s` per [PRODUCTION_READINESS_FINAL_AUDIT.md](file:///d:/DOC%20SEARCH/docs/certification/PRODUCTION_READINESS_FINAL_AUDIT.md#L17)). Offsite S3/KMS automation awaits prod creds. |
| 49 | **Offline-First Clinical Sync & CRDT Vault** | `PARTIAL / SHALLOW` | [blackout-crdt-vault.ts](file:///d:/DOC%20SEARCH/apps/partner-platform/src/services/blackout-crdt-vault.ts#L1-L120) (`245L`) uses IndexedDB + Hybrid Logical Clock (`tickHlc`) + SHA-256 checksums, **but** [offline-sync-service.ts](file:///d:/DOC%20SEARCH/apps/partner-platform/src/services/offline-sync-service.ts#L67-L119) (`221L`) uses **unencrypted `localStorage`** and `Math.random()` token numbers (`OFF-xxx`). |
| 50 | **Horizontal Scaling / Stateless Gateway Readiness** | `PARTIAL / SHALLOW` | `10+` in-memory `Map` stores found across backend (`telemedicine-signaling.routes.ts`, `code-blue.routes.ts`, `hospital-events.routes.ts`, `patient-mobile.routes.ts`, `AiVoiceService.ts`, `BillingManagementService.ts`, `MonetizationEngineService.ts`, `PlatformRevenueWaterfallService.ts`, `CircuitBreakerService.ts`, `LegacyDataMigrationService.ts`). Multi-replica deployments will drop/split state. |
| 51 | **CI/CD, Docker, K8s & Terraform IaC** | `BUILT — NEEDS EXTERNAL CREDS / HARDWARE` | `6` `.github/workflows/*.yml`, `12` `k8s/*.yaml`, `25` `infra/*.tf`, Node 22 LTS, NGINX `security-headers.conf`, PG18/Redis auth compose. External blockers: PR merge, **Cloudflare Tunnel `docsearch.dpdns.org` Error `1033`**, secret manager, managed PG18/Redis. |
| 52 | **Production Observability (APM / Tracing / Error Tracking)** | `MISSING` | **`0`** `@opentelemetry/*`, `@sentry/*`, or `prom-client` packages installed. Only minimal [SystemObservabilityService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/reliability/SystemObservabilityService.ts) (`162L`). |

---

## 3. Top 15 Immediate Production & Hospital Adoption Gaps

These are the concrete gaps stopping a real 10-bed nursing home through 500-bed tertiary hospital from replacing its HIS/EMR with DOC SEARCH tomorrow:

1. **Simulated Critical "AI" Radiology Diagnoses (P0 Clinical Safety):** [radiology-ai.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology-ai.routes.ts#L57-L94) returns fabricated `Tension Pneumothorax` / `Subdural Hematoma` / `STEMI` alerts at `97.4%–99.1%` confidence with zero vision model. Must be disabled/replaced with clear "NOT CONFIGURED" fail-closed status immediately before any pilot.
2. **Fake Approval Outputs on NHCX, PM-JAY, GST E-Invoice & Parchi OCR (P0 Trust/Legal):** Simulated `92%` pre-auth approval (`nhcx-insurance.routes.ts`), hardcoded `'Chhote Lal'` PM-JAY verification (`pmjay-scheme.routes.ts`), local mock GST ACK (`gst-einvoice-engine.ts`), and hardcoded `'Dr. Alok Sharma, MD'` OCR (`patient-mobile.routes.ts:1932`) could trigger false billing/claims or clinical medication errors.
3. **Disconnected Core Hospital UIs vs. Backend APIs:** Flagship screens—`OperationTheatreManagerView.tsx`, `InpatientBedManagementBoard.tsx`, `GstEInvoicingReconcilerView.tsx`, `TpaInsuranceClaimsSettlementView.tsx`—run on local `useState` arrays (`hasApi: false`). Doctors/admins editing beds or OT checklists lose data on page refresh.
4. **Silent Fallback to Fabricated Clinical/Identity Defaults:** `smart-icu.routes.ts` invents normal vitals (`hr=84`, `sbp=120`) and `'Gurdeep Singh'`; `AbdmGatewayService.ts` mints random ABHA IDs when NHA fails; `generic-arbitrage.routes.ts` invents `70%` savings; `emergency-management.routes.ts` falls back to hardcoded names. Healthcare must **fail closed or warn visibly**, never fabricate patient data.
5. **Hardcoded Fallback Secret in `EwanAssistantService.ts:85`:** `'docsearch_b2b_renewal_hmac_secret_2026'` bypasses fail-closed secret discipline if env vars are absent—must throw in production.
6. **`286 / 586` (48.8%) Database Tables Empty in Live Census:** OT, Dietary, Blood Bank, HAI/NABH, BMW, MLC, Radiology sub-tables, and `patient_consents` have **`0` rows**—meaning workflows lack proven real-data round-trips and migration/constraint testing under real volume.
7. **`79` Migration Files vs. `75` Recorded DB Migrations:** Reconcile the 4-entry gap between [meta/_journal.json](file:///d:/DOC%20SEARCH/packages/database/migrations/meta/_journal.json) and `drizzle.__drizzle_migrations` before deploying to managed HA PostgreSQL 18.
8. **Zero Real LLM Provider Wired into `ai-core.ts` & Legacy `gemini-1.5-flash` Tag:** No AI SDK (`@google/genai`, `openai`, `@anthropic-ai/sdk`) is installed; `ai-core.ts` defaults to canned JSON; `AiScribeExtractionService.ts` uses raw `fetch` with deprecated `gemini-1.5-flash` and lacks de-identification / DPA consent gating.
9. **In-Memory `Map` State Breaks Multi-Replica Scaling & Persistence:** `10+` backend files (`telemedicine-signaling`, `code-blue`, `hospital-events`, `patient-mobile`, `AntibiogramCdssService`, `ThreeWayPoMatchingService`, billing/revenue services) hold mutable state in Node RAM—lost on restart and inconsistent across K8s pods.
10. **Telemedicine Unusable Behind Hospital NATs:** [telemedicine-webrtc-client.ts](file:///d:/DOC%20SEARCH/apps/patient-app/src/services/telemedicine-webrtc-client.ts) lacks STUN/TURN servers, polls HTTP every `800ms`, and substitutes a fake animated canvas stream if camera access fails.
11. **PACS Server Stores Index in Local JSON (`pacs-index.json`):** `docsearch-pacs-server.mjs` cannot replicate cleanly across K8s nodes or serve unified RBAC-audited longitudinal radiology histories until indexed in PostgreSQL + S3/object storage.
12. **Unencrypted Offline OPD Token/Receipt Storage (`offline-sync-service.ts`):** Stores patient names/phones/cash receipts in plain `localStorage` and generates collision-prone `Math.random()` token IDs instead of routing through encrypted IndexedDB `blackout-crdt-vault.ts`.
13. **Zero Production Observability / Incident Alerting:** No OpenTelemetry tracing, Sentry error tracking, or Prometheus RED/DB/RLS metrics—an outage or elevated 5xx rate in a live ICU/ER cannot be triaged fast.
14. **Hardcoded Sandbox Header (`'X-CM-ID': 'sbx'`) in `NhaAbdmClient.ts`:** Blocks production ABDM traffic even once real NHA credentials are supplied unless parameterized by env.
15. **Operational & Go-Live Blockers Outside Code:** Unmerged PR (`audit/master-forensic-remediation` → `main`), Cloudflare Tunnel `docsearch.dpdns.org` Error `1033`, missing `partner-platform` native `android/`/`ios/` builds, missing live ABDM/NHCX/GST/WhatsApp/DLT credentials, unverified physical analyzer/printer/RD-Service cabling, and zero 7-day parallel hospital shadow runs.

---

## 4. Competitive Differentiation Table (Honest Positioning)

> [!NOTE]
> Competitor descriptions reflect publicly documented product positioning (`2025–2026`); **no invented revenue, accuracy, market-share, or SLA numbers are claimed.**

| Dimension | **DOC SEARCH (Today, Verified)** | **Epic Systems** *(Global)* | **Oracle Health / Cerner** *(Global)* | **athenahealth** *(Global)* | **Eka Care** *(India)* | **HealthPlix** *(India)* | **Practo** *(India)* | **KareXpert** *(India)* | **MocDoc** *(India)* | **CrelioHealth** *(India)* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Core Wedge** | Unified Hospital + Clinic + LIMS + Pharmacy + Patient OS (`₹0` Free Mode) | Enterprise academic/health-system EHR | Enterprise EHR + cloud OCI health suite | Ambulatory SaaS EHR + RCM services | Mobile-first EMR + ABDM developer/API rails | AI-first OPD EMR for Indian doctors | Consumer marketplace + Practo Ray EMR | Cloud-native multi-hospital HIMS | HMS + PM-JAY / NHCX billing | Diagnostics-first LIMS |
| **Pricing Model** | **₹0 Free, Subscription-Less** (`FREE_PLATFORM_MODE=true`) for verified partners *(hospital bills patient)* | High enterprise license & implementation | Enterprise contract | % of collections / SaaS | Freemium/tiered SaaS + APIs | Subscription SaaS | SaaS + lead/marketplace fees | Enterprise SaaS | Subscription SaaS | Per-test / SaaS |
| **Multi-Tenant Security Architecture** | **Strength:** PG 18, `449/449` `FORCE RLS`, HMAC context, TOTP MFA, `0` prod CVEs | Mature enterprise security & audits | Enterprise cloud security | Mature SaaS compliance | ABDM-aligned cloud | Cloud clinic SaaS | Cloud consumer + clinic | Enterprise cloud HIMS | Cloud HMS | Cloud LIMS |
| **Live Ambient AI Scribe (Multilingual)** | **Behind:** Regex route + disconnected `gemini-1.5-flash` fetch + unverified Whisper wrapper | Native ambient scribe + Art/Emmie/Penny agents | Native OCI clinical AI agent | `athenaAmbient` integrated | AI scribe & record digitization | Mature multilingual AI scribe (`14+` Indian langs noted publicly) | Basic templates/voice evolving | Emerging AI analytics | Limited vs. AI-native EMRs | Not core focus |
| **Autonomous RCM / Denial Prevention** | **Rules Only:** Strong deterministic IRDAI/GIPSA engine; NHCX/GST live rails **mocked** | Mature + Penny billing agent | Full-stack autonomous RCM focus | `athenaCollector` prior-auth strength | Partial | Clinic billing | Clinic billing | Strong multi-loc billing | **Strong** PM-JAY/NHCX FHIR focus | Lab B2B/B2C billing |
| **Lab Analyzer IoT / LIMS** | **Strong Code Foundation:** Real ASTM E1381/HL7 MLLP + hardware agent; awaits live device validation | Enterprise Beaker LIS | PathNet LIS | Partner integrations | Partner/API | Basic lab orders | Basic lab | Integrated LIS | Integrated LIS | **Category Leader** in bidirectional analyzer IoT |
| **Offline-First Rural Continuity** | **Promising:** IndexedDB HLC CRDT vault built; `offline-sync-service` needs hardening | Limited / enterprise HA | Cloud/OCI | Cloud SaaS | Mobile-friendly | Mobile/web | Cloud | Cloud | Cloud | Cloud + edge sync |
| **Production Certifications / Live Proof** | **Pre-pilot (`0` live hospitals, no SOC 2/ISO/NABH audit yet)** | Global standard | Global standard | Large US network | Large Indian clinic/ABHA base | Large Indian doctor base | Broad Indian consumer reach | Established hospital deployments | Established hospital deployments | Broad diagnostics network |

**Honest Takeaway:** DOC SEARCH **already matches or beats many mid-market Indian vendors on multi-tenant database engineering (PostgreSQL 18 `FORCE RLS` + audit chain + security hardening) and breadth of single-codebase ambition**—plus a disruptive `₹0` subscription-less wedge. It **currently trails leaders** on three things that actually decide purchases: (1) **zero real live AI/LLM loops** (vs. Epic, HealthPlix, Eka Care), (2) **zero live hospital runtime proof & un-mocked NHCX/PM-JAY/GST rails** (vs. MocDoc, KareXpert, CrelioHealth), and (3) **disconnected frontend views / empty departmental tables**.

---

## 5. Top 10 AI-Era Game-Changing Initiatives (Ranked by ROI × Effort × Safety)

| Rank | Initiative | Pillar | Effort | Impact | Safety Risk | Why It Beats Incumbents (Non-Gimmick Value) |
| :-: | --- | --- | :---: | :---: | :---: | --- |
| **1** | **Real Multilingual Ambient Scribe (HITL Sign-Off)** | Agentic Clinical OS | M | **H** | Med (mitigated via HITL + deterministic Rx checks) | Cuts OPD typing drastically across Hindi/Hinglish/regional languages → SOAP + ICD-11/SNOMED/RxNorm + drug-allergy/renal-dose guardrail + patient WhatsApp/voice summary. |
| **2** | **Pre-Bill AI Charge-Capture & NHCX/TPA Claim Scrubber** | Autonomous RCM | M | **H** | Low (financial, human review) | Combines existing deterministic `ai-claim-adjudication-engine.ts` with LLM PDF/discharge extraction + live NHCX FHIR bundles to prevent rejections *before* submission. |
| **3** | **Fail-Closed Zero-Fake Clinical Data & Real Live UI Wiring** | Reliability & Trust | M | **H** | **Eliminates P0 risk** | Replaces mock Radiology AI / NHCX / PM-JAY / OCR / `hasApi: false` screens with real DB-backed truth—instant credibility in hospital demos & pilots. |
| **4** | **Multimodal Parchi & Lab Report Explainer (Regional Voice/Text)** | Patient Experience | S–M | **H** | Med (non-diagnostic disclaimer + cited values) | Replaces hardcoded `'Dr. Alok Sharma'` OCR with real Vision LLM/OCR extracting structured meds/labs into Aarogya360 + plain-Hindi/English audio guidance. |
| **5** | **NEWS2 + Sepsis Deterioration Copilot & Shift Handover Summary** | Autonomous Ops | M | **H** | High (advisory-only + deterministic escalation) | Upgrades `smart-icu.routes.ts` & `SepsisDeteriorationSentinelService.ts` with DB persistence, trend deltas, 1-hour bundle timers, and auto-generated SBAR nurse/doctor handover. |
| **6** | **Plug-and-Play Zero-IT Clinic Kit (Analyzer + Thermal + ABDM)** | Edge-First Eng. | M | **H** | Low | Packages `docsearch-hardware-agent.mjs` + `SerialAnalyzerDriverService.ts` as signed 1-click installer + true live ABDM M1–M3 Scan & Share for 10-minute clinic onboarding. |
| **7** | **Predictive Pharmacy Stockout, Expiry & Jan Aushadhi Switch** | Autonomous Ops | S–M | **H** | Low (formulary/pharmacist confirm) | Persists `ThreeWayPoMatchingService` to PG 18, adds rolling demand forecasting + FEFO expiry rescue + **real-DB-only** Jan Aushadhi savings with pharmacist approval. |
| **8** | **Dynamic OPD Wait-Time, No-Show Balancing & Bed Turnaround AI** | Autonomous Ops | M | **M–H** | Low | Uses real queue/encounter/cleaning timestamps to predict OPD delays, send WhatsApp arrival nudges, and shave discharge-to-clean bed turnaround time. |
| **9** | **Tenant-Grounded Real Antibiogram & Antimicrobial Stewardship** | Clinical Safety | S–M | **M–H** | Med (advisory + ID physician override) | Replaces static `AntibiogramCdssService` `Map` with automated quarterly rollups from `clinical.investigation_results` culture/sensitivity rows (WHO AWaRe alerts). |
| **10** | **Ethical ₹0 Free-Platform Flywheel & Trust Graph** | Business Moat | L | **H** | Low (DPDP consent-gated) | Keeps core HIS/EMR **₹0 forever**; builds defensibility via verified ABDM/HPR/HFR trust graph, optional managed HA cloud/hardware SLA, lab/pharmacy fulfillment orchestration, and DPDP-consent-gated anonymized epi analytics. |

### Target Agentic Architecture (Safety-First AI Stack)

```mermaid
flowchart LR
    U["Doctor / Nurse / Patient\n(Hindi, Hinglish, Regional, English)"] --> V["Voice / OCR / FHIR Input\n(Whisper STT / Vision Parser)"]
    V --> P["PHI De-ID & DPDP Consent Gate\n(Tenant RLS + Audit Log)"]
    P --> R["Model Router\n(Primary: Gemini 2.5 Flash/Pro\nFallback: Self-Hosted / Deterministic)"]
    R --> G["Deterministic Clinical Guardrails\n(Allergy, Renal Dose, NEWS2, IRDAI/GIPSA,\nICD-10/11 / RxNorm Validation)"]
    G --> H["Human-in-the-Loop Sign-Off\n(Doctor / Billing Officer Approves)"]
    H --> DB[("PostgreSQL 18\nFORCE RLS + Immutable Audit Chain")]
    H --> O["Outbox / FHIR R4 / WhatsApp\n(ABDM M2/M3, NHCX, Patient Audio Summary)"]
```

---

## 6. Concrete 30 / 60 / 90-Day + 6–12 Month Build & Pilot Plan

### P0 — Days 1–30: Stop the Bleeding & First Live Hospital Pilot Gate

> **Goal:** Zero fake clinical/financial outputs, zero disconnected flagship screens, hardened production observability, and 1 clean single-clinic/small-hospital shadow pilot.

#### P0.1 Eliminate Fake AI, Fake Gateway Approvals & Hardcoded Fallbacks
- **Persona Pain Point:** Doctor risks misdiagnosis from fake `98.7%` pneumothorax alerts; Billing Officer risks legal/financial loss from simulated `92%` NHCX approval or hardcoded `'Chhote Lal'` PM-JAY eligibility; Patient gets wrong prescriptions from static `'Dr. Alok Sharma'` OCR.
- **Current Repo Evidence:** [radiology-ai.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology-ai.routes.ts#L57-L94), [nhcx-insurance.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/nhcx-insurance.routes.ts#L60-L105), [pmjay-scheme.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/pmjay-scheme.routes.ts#L62-L97), `patient-mobile.routes.ts:1932`, [smart-icu.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/smart-icu.routes.ts#L70-L82), [generic-arbitrage.routes.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/generic-arbitrage.routes.ts#L70-L85), [AbdmGatewayService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/AbdmGatewayService.ts#L121-L150), [EwanAssistantService.ts](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/ai/EwanAssistantService.ts#L85).
- **Recommended Architecture:** Feature-flag & fail closed (`503 FEATURE_NOT_CONFIGURED` with structured error payload) whenever a real external gateway or ML endpoint is absent; remove all synthetic default patient names/vitals; require strict Zod input on `smart-icu` vitals; replace `NhaAbdmClient.ts` hardcoded `'X-CM-ID': 'sbx'` with `env.ABDM_CM_ID`; remove hardcoded HMAC fallback in `EwanAssistantService.ts:85`.
- **Clinical / Regulatory / Privacy Risk:** Prevents catastrophic medical-device misrepresentation, NMC/DPDP misrepresentation, and forged billing claims.
- **Effort / Impact / KPI:** Effort **`S–M`** | Impact **`H`** | KPI: **`0`** mock/default clinical or billing responses reachable in `NODE_ENV=production`.
- **Exact Files:** All 8 files listed above + `apps/api-gateway/src/services/partner/NhaAbdmClient.ts`.

#### P0.2 Wire Core Disconnected UIs & Persist In-Memory Services to PostgreSQL 18
- **Persona Pain Point:** Ward Nurses, OT Coordinators, Purchase Managers, and Billing Admins lose state on refresh or across multi-tab/multi-pod deployments.
- **Current Repo Evidence:** `OperationTheatreManagerView.tsx` (`hasApi: false`), `InpatientBedManagementBoard.tsx` (`hasApi: false`), `GstEInvoicingReconcilerView.tsx` (`hasApi: false`), `TpaInsuranceClaimsSettlementView.tsx` (`hasApi: false`), `ThreeWayPoMatchingService.ts` (in-memory array), `AntibiogramCdssService.ts` (in-memory `Map`), `offline-sync-service.ts` (plain `localStorage`), `10+` backend `Map` buffers.
- **Recommended Architecture:** Connect UI views to existing backend routes via `secureFetch()`; create RLS-protected PG 18 tables for PO 3-way matching & antibiogram rollups; move `telemedicine-signaling`, `code-blue`, and `hospital-events` fan-out to **Redis Pub/Sub + PG session records**; route `offline-sync-service.ts` through encrypted IndexedDB `blackout-crdt-vault.ts` + UUID/HLC token IDs.
- **Clinical / Regulatory / Privacy Risk:** Eliminates PHI leakage in unencrypted `localStorage` and split-brain bed/OT states.
- **Effort / Impact / KPI:** Effort **`M–L`** | Impact **`H`** | KPI: **`0`** core hospital UIs on `DEFAULT_*` mock arrays; **`0`** PHI in `localStorage`; restart persistence test passes 100%.
- **Exact Files:** Above UI views + `ThreeWayPoMatchingService.ts`, `AntibiogramCdssService.ts`, `offline-sync-service.ts`, `telemedicine-signaling.routes.ts`.

#### P0.3 Migration Ledger Check, Observability & Live Production Cutover
- **Persona Pain Point:** Ops team cannot trace a slow OPD save or detect elevated 5xx/RLS errors; `docsearch.dpdns.org` returns Cloudflare `1033`.
- **Current Repo Evidence:** `79` journal entries vs `75` DB rows in `drizzle.__drizzle_migrations`; `0` OTel/Sentry/`prom-client` packages; `PRODUCTION_READINESS_FINAL_AUDIT.md` external blocker list.
- **Recommended Architecture:** Verify the 4 missing tags in `drizzle.__drizzle_migrations` once PG 18 is up; add `@opentelemetry/sdk-node` + `@sentry/node` (with PHI scrubbing beforeSend!) + `prom-client` `/metrics` scraped on internal port; wire STUN/TURN (`coturn` or managed TURN) into `telemedicine-webrtc-client.ts` & replace `800ms` polling with SSE/WebSocket; finish PR merge, `cloudflared` tunnel, and managed HA PG18/Redis.
- **Clinical / Regulatory / Privacy Risk:** Enforce zero PHI/tokens/Aadhaar/ABHA in Sentry/OTel spans (DPDP Act minimization).
- **Effort / Impact / KPI:** Effort **`S–M`** | Impact **`H`** | KPI: 100% migration parity (`79/79`), `p95 < 300ms` OPD API latency tracked live, alert delivery `< 60s`.
- **Exact Files:** `packages/database/migrations/meta/_journal.json`, `apps/api-gateway/package.json`, `apps/api-gateway/src/server.ts`, `apps/patient-app/src/services/telemedicine-webrtc-client.ts`.

---

### P1 — Days 30–60: Win Daily Doctor, Lab & Pharmacy Adoption Over Incumbents

#### P1.1 Real Multilingual Ambient Scribe (Hindi/Hinglish/Regional → Signed Rx in `<15s`)
- **Persona Pain Point:** Doctors type 2–4 minutes per OPD patient and hate clunky HIS dropdowns (why HealthPlix & Eka Care win clinics).
- **Current Repo Evidence:** `whisper-stt-provider.ts` (`603L` local Whisper wrapper) + `AiScribeExtractionService.ts` (uses legacy `gemini-1.5-flash` fetch, zero SDK, no consent gate) + `ai-scribe.routes.ts` (regex-only!).
- **Recommended Architecture:** Install `@google/genai` (primary: **Gemini 2.5 Flash** structured JSON output for speed/cost; **Gemini 2.5 Pro** escalation for complex multi-morbidity notes; fallback: self-hosted Whisper + local deterministic formulary extractor—*clearly badged `DRAFT — OFFLINE RULE PARSER`*). Add **DPDP recording consent capture** → **PHI scrubbing** → **structured SOAP + ICD-10/11 + SNOMED CT/RxNorm normalization** → **deterministic drug-allergy, renal-dose & duplicate-therapy checks** → **mandatory doctor 1-tap sign-off** → immutable audit event in `core.audit_events`. Unify `ai-scribe.routes.ts` onto `AiScribeExtractionService.ts` + `ai-core.ts`.
- **Clinical / Regulatory / Privacy Risk:** Hallucinated dose/drug risk mitigated by formulary whitelisting + hard HITL sign-off + NMC telemedicine/EMR accountability log. Zero audio retention after transcription (already modeled in `whisper-stt-provider.ts`).
- **Effort / Impact / KPI:** Effort **`M`** | Impact **`H`** | KPI: OPD time-to-signed-Rx (target: measure baseline vs. pilot), physician edit-distance `< 15%` before sign-off, `0` auto-dispatched unsigned prescriptions.
- **Exact Files:** `apps/api-gateway/src/ai/provider-interface.ts`, `apps/api-gateway/src/services/partner/AiScribeExtractionService.ts`, `apps/api-gateway/src/routes/partner/ai-scribe.routes.ts`, `apps/partner-platform/src/components/` scribe desk.

#### P1.2 Real Parchi OCR & Patient WhatsApp/Voice Lifecycle
- **Persona Pain Point:** Patients leave with crumpled paper prescriptions and forget doses, leading to missed follow-ups and poor chronic control.
- **Current Repo Evidence:** `patient-mobile.routes.ts:1932` (static OCR mock), `MetaWhatsAppClient.ts` / `WhatsAppCloudApiService.ts` (awaiting Meta creds), `chronic-refill.routes.ts` (`doseLogMap` in memory).
- **Recommended Architecture:** Replace OCR mock with **Vision LLM (`gemini-2.5-flash` multimodal JSON schema)** cross-checked against `clinical.medication_catalog` (`528+` items) + mandatory patient confirmation UI; generate vernacular (Hindi/English/regional) WhatsApp care summary + TTS audio clip (`tts-provider.ts`) *only after* doctor sign-off; persist dose logs in PostgreSQL 18.
- **Clinical / Regulatory / Privacy Risk:** Misread handwriting risk → highlight low-confidence fields for manual check + never auto-change doctor prescriptions; DPDP opt-in per WhatsApp number.
- **Effort / Impact / KPI:** Effort **`S–M`** | Impact **`H`** | KPI: Follow-up adherence %, refill completion rate, OCR field-level correction rate tracked on a 200-parchi golden eval set.
- **Exact Files:** `apps/api-gateway/src/routes/patient/patient-mobile.routes.ts`, `apps/api-gateway/src/routes/patient/chronic-refill.routes.ts`, `apps/api-gateway/src/services/communication/WhatsAppCloudApiService.ts`.

#### P1.3 Zero-IT Hardware Connector Kit + Live ABDM M1–M3 & PACS PG/S3 Storage
- **Persona Pain Point:** Small nursing homes lack IT teams to configure COM ports, thermal printers, Zebra barcodes, RD biometric scanners, or PACS AE titles.
- **Current Repo Evidence:** `SerialAnalyzerDriverService.ts` (`711L`), `docsearch-hardware-agent.mjs` (`851L`), `docsearch-pacs-server.mjs` (`827L`, local JSON index), `AbdmGatewayService.ts` / `NhaAbdmClient.ts`.
- **Recommended Architecture:** Package hardware agent as signed Windows/Linux tray service with auto-discovery + heartbeat telemetry in `iot_connected_devices`; move PACS study index from `pacs-index.json` into PG 18 (`radiology_*` tables) + S3-compatible encrypted object storage; run live ABDM Sandbox → M1–M3 certification (Scan & Share, HIP push, HIU consent-gated fetch) with env-driven `X-CM-ID`.
- **Clinical / Regulatory / Privacy Risk:** Strict ABDM HFR/HPR verification, immutable consent artifacts (`patient_consents` table), encrypted DICOM storage at rest.
- **Effort / Impact / KPI:** Effort **`M`** | Impact **`H`** | KPI: Clinic onboarding time (`< 30 min` target measured in pilot), analyzer auto-ingest error rate `< 0.5%`, ABDM M1–M3 certification passed.
- **Exact Files:** `scripts/docsearch-hardware-agent.mjs`, `scripts/docsearch-pacs-server.mjs`, `apps/api-gateway/src/services/partner/NhaAbdmClient.ts`, `apps/api-gateway/src/services/partner/AbdmGatewayService.ts`.

---

### P2 — Days 60–90: Category-Defining AI Moat (Operations & Zero-Leakage RCM)

#### P2.1 Autonomous Pre-Bill Charge Capture & Real NHCX/TPA Claim Scrubber
- **Persona Pain Point:** Hospitals bleed revenue from missed OT/ICU consumables and wait hours/days for TPA pre-auth queries & rejections.
- **Current Repo Evidence:** Deterministic [ai-claim-adjudication-engine.ts](file:///d:/DOC%20SEARCH/packages/shared-core/src/claims/ai-claim-adjudication-engine.ts) (`390L`) exists; `nhcx-insurance.routes.ts` & `pmjay-scheme.routes.ts` are mocked; `TpaInsuranceClaimsSettlementView.tsx` has `hasApi: false`.
- **Recommended Architecture:** Wire **real NHCX FHIR R4 Claim/PreAuth bundles** (`nhcx-fhir-claim-builder.ts`) via live NHA participant creds; layer an **LLM Document Completeness & Charge-Capture Auditor** comparing nursing/OT/lab orders vs. draft bill items to flag unbilled consumables & missing histopathology/implant invoices *before* submission; auto-draft denial-appeal packets citing IRDAI clauses for billing officer sign-off.
- **Clinical / Regulatory / Privacy Risk:** Zero automated claim submission without human billing approval; full audit trail of IRDAI rules vs. LLM suggestions; DPDP encryption for uploaded discharge PDFs.
- **Effort / Impact / KPI:** Effort **`M–L`** | Impact **`H`** | KPI: First-pass claim acceptance %, average query-turnaround hours, missed-charge recovery INR/100 discharges (measured in pilot—no pre-claimed numbers).
- **Exact Files:** `apps/api-gateway/src/routes/partner/nhcx-insurance.routes.ts`, `apps/api-gateway/src/routes/partner/pmjay-scheme.routes.ts`, `packages/shared-core/src/claims/ai-claim-adjudication-engine.ts`, `apps/company-platform/src/components/billing/TpaInsuranceClaimsSettlementView.tsx`.

#### P2.2 Predictive Hospital Command Center (Bed/ALOS, OPD Load, NEWS2 + SBAR, Stockout)
- **Persona Pain Point:** Hospital owners see yesterday's Excel sheets—not today's ICU deterioration trends, discharge bottlenecks, or expiring antibiotics.
- **Current Repo Evidence:** `smart-icu.routes.ts`, `SepsisDeteriorationSentinelService.ts`, `bed-turnaround.routes.ts`, `command-center.routes.ts`, `AntibiogramCdssService.ts`.
- **Recommended Architecture:** Persist vitals trends & qSOFA/NEWS2/PEWS scores to PG 18; build **transparent statistical/time-series baselines first** (EWMA/XGBoost-style interpretable features—no black-box hype!) for expected discharge window, bed-clean SLA breach risk, OPD wait-time prediction, and pharmacy stockout/expiry alerts; use LLM strictly for **grounded SBAR shift-handover summaries** citing exact timestamped DB rows. Replace static `AntibiogramCdssService` `Map` with automated rollups from `clinical.investigation_results`.
- **Clinical / Regulatory / Privacy Risk:** Deterioration scores remain **decision-support advisories** (never autonomous medication changes), aligned with CDSCO/SaMD caution and NMC oversight.
- **Effort / Impact / KPI:** Effort **`M`** | Impact **`H`** | KPI: Bed turnaround minutes, pharmacy expiry write-off %, OPD wait-time variance, sepsis 1-hour bundle completion %.
- **Exact Files:** `apps/api-gateway/src/routes/partner/smart-icu.routes.ts`, `apps/api-gateway/src/services/clinical/SepsisDeteriorationSentinelService.ts`, `apps/api-gateway/src/services/clinical/AntibiogramCdssService.ts`, `apps/api-gateway/src/routes/partner/bed-turnaround.routes.ts`.

---

### P3 — Months 6–12: Market Leadership & Defensible ₹0 Ecosystem Moat

#### P3.1 Partner Native Mobile Apps, Real Radiology AI Partner Integration & Eval Benchmarks
- **Persona Pain Point:** Ward doctors/nurses want fast native push alerts (`CRITICAL_LAB`, `CODE_BLUE`, `NEWS2 >= 7`), not just browser tabs; hospitals demand clinically validated AI, not DIY claims.
- **Current Repo Evidence:** `apps/partner-platform` lacks `android/` & `ios/`; `radiology-ai.routes.ts` is mocked.
- **Recommended Architecture:** Generate & harden Capacitor 6 `android/`/`ios/` apps for `partner-platform` with FCM push; instead of inventing an uncertified radiology model, integrate **CDSCO/CE/FDA-cleared third-party DICOM AI endpoints** (via standardized webhook/FHIR DiagnosticReport contract with human radiologist sign-off); publish **open, reproducible clinical-safety eval suites** (Hindi/Hinglish SOAP extraction, allergy/renal guardrails, claim-rule accuracy) run in CI.
- **Clinical / Regulatory / Privacy Risk:** Avoids uncertified SaMD liability while delivering hospital-grade diagnostic triage safely.
- **Effort / Impact / KPI:** Effort **`L`** | Impact **`H`** | KPI: Critical-alert acknowledge latency `< 90s`, CI clinical-eval regression gate passing `100%` critical allergy catches.

#### P3.2 Multi-Hospital Referral Network, FHIR App Marketplace & Ethical ₹0 Flywheel
- **Persona Pain Point:** Referrals between PHCs, clinics, labs, pharmacies, and tertiary hospitals still happen via WhatsApp screenshots; competitors lock hospitals into high per-seat SaaS rent.
- **Current Repo Evidence:** `FREE_PLATFORM_MODE=true`, `AbdmEvidenceEngine.ts`, `patient-360-continuity.routes.ts`, `public-booking.routes.ts`.
- **Recommended Architecture:** Keep core HIS/EMR/LIMS/Pharmacy **₹0 forever (zero paywalls)**. Build sustainable, transparent revenue **outside** core access:
  1. **Opt-in Managed Enterprise Hosting, Dedicated Cloud/HA & Priority SLA** (self-hosting remains free).
  2. **Pre-configured Plug-and-Play Hardware Kits** (optional analyzer bridges, thermal/barcode printers, Soundbox).
  3. **Consent-Gated Ecosystem Fulfillment & Interop APIs** (labs, pharmacies, TPAs, diagnostic AI vendors, ambulance/referral networks—zero hidden data monetization).
  4. **Aggregated, De-Identified Epidemiological Dashboards** *only* with explicit DPDP-compliant consent & legal review.
- **Compliance & Governance Milestone:** Commission formal **ISO 27001 / SOC 2 Type II**, **NABH Digital Health Standards** readiness review, **DPDP Act DPO & breach-response drills**, and **CDSCO SaMD** legal classification for every AI module.
- **Effort / Impact / KPI:** Effort **`L`** | Impact **`H`** | KPI: Cross-facility ABDM referral completion rate, active verified partner retention, external third-party audit pass count.

---

## 7. Final Executive Verdict

### What Makes DOC SEARCH **Top-Notch Today** (Verified Strengths)
1. **Security & Database Architecture Better Than Most Mid-Market Indian HIS Products:** PostgreSQL 18.4 with `586` tables, `449/449` `FORCE RLS`, HMAC-signed tenant context, least-privilege `docsearch_app`, `1,091` FKs, `18,585` immutable audit events, `0` prod CVEs, `112/112` Zod-guarded route files, `215` CSRF-safe `secureFetch()` calls, RFC 6238 TOTP MFA, verified encrypted DR restore (`42,792` rows in `22.94s`).
2. **Genuine Hardware & Interop Engineering Already Written:** Real ASTM E1381/E1394 & HL7 MLLP serial/TCP driver (`711L`), localhost hardware agent (`851L`), DICOM C-STORE/DICOMweb server (`827L`), ABDM client + crypto evidence engine (`572L`), Whisper zero-retention wrapper (`603L`), and deterministic IRDAI/GIPSA claim adjudication (`390L`) & GSTIN checksum engines.
3. **Disruptive Category Wedge:** `₹0` Free, Subscription-Less Mode (`FREE_PLATFORM_MODE=true`) combined with single-platform breadth (Hospital + Clinic + LIMS + Pharmacy + Aarogya360 Patient App) removes the #1 adoption barrier for Tier-2/3 Indian clinics and nursing homes.

### What Is Required to Become the **#1 Healthcare OS**
**Do NOT build more shiny menus or new modules yet.** You already have **96.2% code surface** and only **23.1% strictly `LIVE & VERIFIED`** (**34.6%** incl. external-cred-gated rails). The exact path to market leadership is disciplined depth:

1. **Month 1 (Honesty & Wiring):** Kill every mock AI/gateway/default-patient output (`radiology-ai`, `nhcx`, `pmjay`, `ocr`, `smart-icu`, `AbdmGatewayService` fallback, `EwanAssistantService:85`), wire the disconnected flagship UIs (`OT`, `IPD Beds`, `GST`, `TPA`) to real DB routes, fix `79 vs 75` migrations, add OTel/Sentry/`TURN`, bring `docsearch.dpdns.org` online, and run a **7-day parallel shadow pilot** in 1 real clinic/hospital.
2. **Month 2 (10× Daily UX):** Ship the real **Gemini 2.5 + Whisper multilingual ambient scribe** with strict doctor sign-off & deterministic allergy/renal guardrails, real **Parchi Vision OCR + WhatsApp voice summary**, live **ABDM M1–M3**, and **1-click analyzer/printer hardware installer**.
3. **Month 3+ (Unfair AI Moat):** Launch **zero-leakage pre-bill charge capture + real NHCX claim scrubbing**, **PG-persisted NEWS2/SBAR & real antibiogram CDSS**, **native partner apps**, and **independent ISO 27001 / SOC 2 / NABH Digital** certification—turning DOC SEARCH's architectural lead into verified hospital outcomes that competitors cannot copy behind legacy pricing walls.

> **Current Verdict:** **`NOT YET READY TO REPLACE A LIVE HOSPITAL HIS`** (`PRE-PILOT / STRONG SECURITY & DB FOUNDATION`).  
> **Fastest Honest Milestone:** Complete **P0.1–P0.3** (~2–4 focused weeks) to reach **`READY FOR 1-HOSPITAL SHADOW PILOT`**, then **P1.1–P1.3** to win real daily doctor adoption against HealthPlix, Eka Care, MocDoc, and CrelioHealth.

---

## 8. Post-Remediation Delta Table (Code-Level Technical Remediation — P0 → P1)

> [!NOTE]
> The baseline sections (Sections 1–7, commit `9078420`) are preserved untouched for audit traceability. The delta below records **verified code-level changes** completed and tested on branch `audit/master-forensic-remediation`.

| Truth Tier | Baseline (`9078420`, 52 Modules) | Post-Remediation (52 Modules) | Delta | Key Modules Re-Classified |
| --- | :---: | :---: | :---: | --- |
| **`LIVE & VERIFIED`** | **12 (23.1%)** | **15 (28.8%)** | **+3** | `ThreeWayPoMatching` (`#19`), `AntibiogramCdss` (`#44`), `SepsisSentinel` (`#43`) persisted to PG 18 `FORCE RLS`; `80/80` migrations reconciled; `594` total tables (`+8`). |
| **`BUILT — NEEDS EXTERNAL CREDS / HARDWARE`** | **6 (11.5%)** | **14 (26.9%)** | **+8** | `Radiology AI` (`#40`), `NHCX` (`#24`), `PM-JAY` (`#25`), `GST E-Invoice` (`#22`), `Parchi OCR` (`#29`), `AI Core Orchestrator` (`#38`), `Ambient Scribe` (`#39`), `Observability` (`#52`) — all now have real fail-closed adapters/SDKs (`@google/genai`, `@sentry/node`, `prom-client`, OTel OTLP HTTP) with zero synthetic production outputs. |
| **`PARTIAL / SHALLOW`** | **25 (48.1%)** | **22 (42.3%)** | **-3** | Disconnected UIs (`OT`, `IPD Beds`, `GST`, `TPA`, `eMAR`), `smart-icu`, `generic-arbitrage`, `emergency-management`, `offline-sync-service`, `telemedicine-signaling` (PG 18 + SSE + TURN config), `hospital-events` (Redis Pub/Sub, no wildcard CORS), `code-blue` (PG + Pub/Sub), `BillingManagementService` replay ledger, `AiVoiceService` distributed cache, `LegacyDataMigrationService` DB history, `docsearch-pacs-server` PG/S3 abstraction all hardened; empty departmental tables still await live pilot data. |
| **`MOCK / STATIC / DEMO`** | **7 (13.5%)** | **0 (0.0%)** | **-7** | **Zero** hardcoded mock AI, fake pre-auth/PM-JAY/GST approvals, static OCR prescriptions, fake `70%` savings, or seeded `ThreeWayPoMatching`/`Antibiogram` production paths remain. |
| **`MISSING`** | **2 (3.8%)** | **1 (1.9%)** | **-1** | Observability (`@sentry/node` + `prom-client` + OTel) implemented; only `partner-platform` native `android/`/`ios/` Capacitor builds remain missing. |
| **Total Verified Code Core (`Live + Ext`)** | **18 / 52 (34.6%)** | **29 / 52 (55.8%)** | **+11 (+21.2 pp)** | **Strictly `LIVE & VERIFIED` = 28.8%**; **Hospital Production-Operated = 0.0%** (awaiting external creds, infra & 7-day shadow run). |

### Verified Post-Remediation Checks Executed
- **Workspace Build:** `corepack pnpm -r build` — **EXIT 0** (all 13 projects including 4 Vite bundles).
- **ESLint:** `corepack pnpm exec eslint . --max-warnings=0` — **EXIT 0** (0 errors, 0 warnings).
- **Supply Chain Audit:** `corepack pnpm audit --prod` — **EXIT 0** (`No known vulnerabilities found`, `0/0/0/0`, added `glob >= 15.0.14` override for `@sentry/bundler-plugins`).
- **Migration Ledger:** `drizzle.__drizzle_migrations` reconciled **`80/80`** with `meta/_journal.json` (`0075`–`0078` backfilled after object verification without re-running `0076` secret rotation; `0079_remediation_persistent_stores.sql` applied transactionally).
- **Database RLS Suites:** `adversarial-two-tenant-rls.test.mjs` (`12/12` PASS), `comprehensive-rls-isolation.test.mjs` (`7/7` PASS), `critical-empty-tables-rls.test.mjs` (`2/2` PASS covering all 8 new `0079` tables + critical domain tables).
- **DR Backup/Restore:** `dr-backup-restore.test.mjs` (`4/4` PASS, **`9 schemas, 594 tables, 42,824 rows`**, zero record loss, **`RTO 24.62s`**).
- **Remaining Database Suites:** `encryption-at-rest` (`4/4`), `migration-integrity` (`3/3`), `read-write-split` (`1/1`), `sec-rls-unforgeable-spoofing` (`8/8`), `seed-environment-gating` (`3/3`) — all PASS (`20/20` incl. subtests, `REM_DB_EXIT=0`).
- **Security Audits:** `adversarial-security-audit.mjs` (`39/39` blocked), `p0-production-security-audit.mjs` (`10/10` PASS).
- **Targeted P0/P1 Remediation Verification:** `tests/security/remediation-p0-p1-verification.test.mjs` (`3/3` PASS) — confirms `503` fail-closed on unconfigured `radiology-ai`, `nhcx`, `pmjay`, `gst`, `ocr`; `400` on invalid `smart-icu` vitals; `matched: false`/`null` on `generic-arbitrage`; `EwanAssistantService` HMAC fail-closed; `AbdmGatewayService` + dynamic `ABDM_CM_ID`; `MetaWhatsAppClient` `NOT_CONFIGURED`; `/metrics` `200`; UI `secureFetch()` wiring with zero `DEFAULT_*`/`INITIAL_*` fallback arrays or plaintext PHI `localStorage`; PG 18 persistence under `withSecurityContext(...)`.
- **AI Scribe Clinical Safety Eval:** `tests/clinical/ai-scribe-safety-eval.mjs` (`6/6` PASS — penicillin allergy block, renal NSAID quarantine, duplicate therapy detection, PHI redaction, no fabricated vitals, empty transcript rejection).

### Remaining External-Only Blockers (Out of Code Scope)
1. Live credentials for Gemini (`GEMINI_API_KEY`, `OCR_VISION_PROVIDER=GEMINI_VISION`), NHA ABDM (`ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET`, `ABDM_CM_ID`), NHCX (`HCX_BASE_URL`, `HCX_PARTICIPANT_CODE`, `HCX_AUTH_TOKEN`), PM-JAY TMS, GST IRP/GSP, Meta WhatsApp, TRAI DLT SMS, Sentry DSN, OTel OTLP endpoint, and TURN relay (`VITE_TURN_SERVER_URL`).
2. Cloudflare Tunnel connector (`docsearch.dpdns.org` Error `1033`), managed HA PostgreSQL 18 / Redis 7, secret manager injection, and PR merge (`audit/master-forensic-remediation` → `main`).
3. Native Capacitor `android/`/`ios/` projects for `apps/partner-platform` (if app-store release desired).
4. On-site physical analyzer/printer/RD-Service cabling, CDSCO/DPDP/NABH legal review, and 7-day parallel hospital shadow pilot.
