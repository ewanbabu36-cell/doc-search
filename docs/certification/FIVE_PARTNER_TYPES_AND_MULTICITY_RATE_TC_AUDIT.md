# Five Partner Types & Multi-City Rate Cards / Versioned Terms & Conditions Audit & Remediation Report

**Audit Date:** 2027-01-02  
**Branch:** `audit/master-forensic-remediation` (base commit `dcf2638`)  
**Scope:** Independent technical, logical, and real-world enterprise audit + remediation across all **5 core DocSearch partner types** (`HOSPITAL`, `CLINIC`, `PATHOLOGY`, `PHARMACY`, `DIAGNOSTIC_CENTRE`) and **multi-city / multi-branch unique Rate Cards & versioned Terms & Conditions (T&C)**.

> **Core Invariants Preserved:** `FREE_PLATFORM_MODE=true` (₹0 SaaS subscription for verified partners), central Cashier-only payment collection (SoD), hospital-to-patient billing, KYC verification gate, RBAC, RFC 6238 TOTP MFA, CSRF (`secureFetch`), Zod validation, and HMAC-signed PostgreSQL 18 `FORCE ROW LEVEL SECURITY`. Zero fake clinical, financial, AI, or compliance defaults were introduced.

---

## 1. Executive Summary: Multi-City Unique Partner Rates & Terms (Before vs. After)

In India, a partner in Patna (Bihar, GST state code `10`, Tier 2) and a partner or branch in Mumbai (Maharashtra, GST state code `27`, Metro) legally and commercially require **completely independent**:
- Room rent, OPD consultation, lab test, radiology, and pharmacy tariffs (₹0 platform fee means each partner sets 100% of its own pricing).
- GST place-of-supply calculations (CGST + SGST intrastate vs. IGST interstate across all 36 Indian States & UTs, GST Notification 04/2022 room rent > ₹5,000/day = 5% without ITC, ICU/CCU/ICCU/NICU/PICU/MICU/HDU 100% exempt, cosmetic = 18%, DPCO ceiling price validation).
- Statutory branch accreditations (`nabl_accredited`, `nabl_cert_number`, `drug_license_20b`, `drug_license_21b`, `aerb_license_number`, `pcpndt_reg_number`, `offers_ultrasound`).
- Cancellation, refund, follow-up validity, emergency/night surcharge, pharmacy return/cut-strip, home collection, credit/wholesale, NABL, and PC-PNDT Terms & Conditions.

### Before vs. After Architecture

| Dimension | Before (Audit Finding) | After (Implemented & Verified) |
| :--- | :--- | :--- |
| **Price List Overrides** | `clinical.billing_price_list_items` had zero references in `apps/api-gateway/src`; `POST /price-lists` dropped items; `/multiplier` only wrote metadata JSONB. | Real CRUD at `/api/v1/partner/billing/rate-cards/price-lists/:id/items` + `PriceResolutionEngine.resolveQuote()` reading branch/city/payer overrides with deterministic precedence. |
| **Auto-Seeding Fake Tariffs** | `GET /price-lists` and `GET /fee-matrix` silently inserted fake schedules & fees on read. | Removed auto-seeding completely; routes return empty arrays `[]` until partner configures real tariffs. |
| **GST & State Registry** | Only 17 of 36 Indian state codes in `WholesaleInvoiceIngestionService.ts`; `TaxEngineService` omitted `COSMETIC` 18% and `patientState`/`facilityState`. | Full 36 Indian GST state/UT registry (`INDIAN_GST_STATE_CODES`), `resolveIndianStateCode()`, `computeGstBreakdown()`, and `assertDpcoCompliance()` shared across quote engine, tax engine, IPD billing, and wholesale ingestion. |
| **Branch Scoping & RLS** | `BillingManagementRepository.ts` overwrote valid `branchId` with `LIMIT 1`; ~17 billing routes bypassed `withSecurityContext`. | Preserves caller's valid tenant-scoped `branchId`; billing catalog, price lists, fee matrix, charges, and all new routes wrapped in `withSecurityContext`. |
| **Terms & Conditions** | `company.partner_agreements` unused except `DELETE`; no versioned immutable partner/branch T&C or patient acceptance hash proof. | Migration `0080` creates `clinical.partner_terms_policies`, `clinical.partner_terms_versions`, and `clinical.terms_acceptance_records` with `FORCE ROW LEVEL SECURITY` + `TermsPolicyEngine` (SHA-256 content hash, auto-supersede, precedence `Branch+Scope -> Tenant+Scope -> Branch+GLOBAL -> Tenant+GLOBAL`, hash-checked acceptance returning `409` on mismatch). |
| **Currency Default** | `billing_price_lists`, `consultation_fee_matrices`, and `billing_invoices` defaulted to `USD`; `CashierSessionView` & `RadiologyProcedureCatalogView` displayed `$`. | Migration `0080` sets DB & Drizzle default to `INR`; UI updated to `₹`. |
| **Admin Override Hygiene** | Client-trusted `approverRole`, `supervisorRole`, `expectedDrawerCashOverride`, and hardcoded PIN `'9948'` in `billing-management.routes.ts`. | Enforces server-side `request.session.roles`, persisted `billing_cashier_sessions` expected drawer balance, and write-role check on `guardian-call-log`. |
| **Blanket TPA Commercial Block** | `billing-management.routes.ts` ran `requireModuleCommercialAccess('TPA_INSURANCE')` on every billing route (blocking cash-only clinics/labs/pharmacies). | Scoped strictly to `/tpa/*` and `/pre-auth` endpoints. |

---

## 2. Database Migration `0080` & Core Engines

- **Migration:** [`0080_multicity_partner_rates_terms_and_safety.sql`](file:///d:/DOC%20SEARCH/packages/database/migrations/0080_multicity_partner_rates_terms_and_safety.sql) (28 statements executed cleanly on live PostgreSQL 18.4; journal `idx: 80` updated).
  - Geo/tax/statutory columns on `clinical.operational_facilities`.
  - HSN/SAC, `is_cosmetic`, `gst_rate_override` on `clinical.billing_service_catalog`.
  - `payer_category`, `payer_client_id`, `city_code`, `state_code`, `priority`, `multiplier_pct`, `parent_price_list_id`, `is_default`, `version`, `approved_by/at` on `clinical.billing_price_lists`.
  - `branch_id`, `emergency_surcharge_pct`, `night_surcharge_pct`, `discount_cap_pct`, `copay_pct` on `clinical.billing_price_list_items`.
  - Visit-type fees (`follow_up_fee_amount`, `emergency_fee_amount`, `teleconsult_fee_amount`, `emergency_surge_multiplier`) on `clinical.consultation_fee_matrices`.
  - `base_price`, `is_nabl_scope`, `hsn_sac_code` on `clinical.investigation_catalog`; `workstation_id`, `quality_remarks`, `analyzer_id`, `metadata` on `clinical.investigation_specimens`.
  - `mrp`, `hsn_code`, `gst_rate`, `dpco_ceiling_price`, `is_cold_chain`, `schedule_type` on `clinical.medication_catalog`; `mrp`, `ptr`, `pts`, `gst_rate`, `hsn_code` on `clinical.pharmacy_batches`.
  - Fail-closed `DEFAULT false` on `clinical.radiology_preparation_records` safety columns (`mri_metal_screening_cleared`, `pregnancy_status_confirmed_negative`, `renal_egfr_adequate`, `informed_consent_signed`, `is_ready_for_scan`).
  - Branch-scoped unique index `idx_rpc_tenant_branch_code` + contrast/STAT/film/TAT columns on `clinical.radiology_procedure_catalog`.
  - GST/POS/CGST/SGST/IGST/`price_list_id`/`terms_version_id` snapshot columns on `clinical.billing_invoices` and `clinical.billing_invoice_items`.
  - New RLS-protected tables: `clinical.partner_terms_policies`, `clinical.partner_terms_versions`, `clinical.terms_acceptance_records` (`relrowsecurity: true`, `relforcerowsecurity: true`, `docsearch_app` grants verified).
- **Engines & Routes:**
  - [`PriceResolutionEngine.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/PriceResolutionEngine.ts)
  - [`TermsPolicyEngine.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/TermsPolicyEngine.ts)
  - [`rates-and-terms.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/rates-and-terms.routes.ts) — 13 routes including `GET/PATCH /facilities/:branchId/tax-profile`, `GET/POST/DELETE /rate-cards/price-lists/:id/items`, `POST /rate-cards/resolve-quote`, `GET /terms-policies`, `GET /terms-policies/effective`, `POST /terms-policies/publish`, `POST /terms-policies/accept`, and fail-closed `GET /api/v1/public/partners/:slug/rates-and-terms` (`404` on unknown slug).
  - [`PartnerRatesAndTermsView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/PartnerRatesAndTermsView.tsx) mounted inside [`BillingDomainManager.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/BillingDomainManager.tsx) (`More Billing Tools` → `Multi-City Rates & T&C`).

---

## 3. Independent Audit & Remediation Status — All 5 Partner Types

### 3.1 `HOSPITAL`
- **Fixed & Verified:**
  - `FREE_PLATFORM_MODE=true` honored in [`inpatient-management.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/inpatient-management.routes.ts) (no artificial 10-bed ceiling) and [`PartnerPlatformShell.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/PartnerPlatformShell.tsx) (disables locked upgrade badges in free mode).
  - [`InpatientManagementRepository.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/InpatientManagementRepository.ts): deduplicates unified department charges by `sourceEntityId`, inserts `billing_invoice_items` for captured dept charges and marks `billing_charges.status = 'BILLED'`, and replaces flat 5% tax with `computeGstBreakdown()` (GST 04/2022 ₹5,000 room rent rule + ICU/CCU/NICU/SICU/HDU exemption).
  - [`smart-icu.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/smart-icu.routes.ts): added `requireModuleCommercialAccess('EMERGENCY_ICU')`, `requireRoles(...)`, and `withSecurityContext`.
  - [`ot-management.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/ot-management.routes.ts): removed `:${Date.now()}` suffix from `sourceEntityId` (restores idempotency).
  - [`DischargeWorkbenchView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/DischargeWorkbenchView.tsx): removed hardcoded `'mock-adm-1'` all-green demo clearance state.
  - [`CashierSessionView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/CashierSessionView.tsx): replaced `$` with `₹`.
  - [`AdminGuardianDuesDeskView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/AdminGuardianDuesDeskView.tsx): sends itemized `items: [{ description, quantity, unitPrice }]` for all non-ICU department charges.
  - [`DepartmentChargeService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/DepartmentChargeService.ts): delegates missing unit prices to `priceResolutionEngine.resolveQuote()` before failing closed with `pricePending: true`.
- **Remaining Honest Backlog:** `LiveIcuTelemetryCodeBlueView.tsx` is now clearly badged `TRAINING / SIMULATED WAVEFORM PREVIEW — NOT LIVE BEDSIDE DATA` (awaiting real bedside HL7/FHIR monitor streaming); pro-rata bed-transfer segment billing (multiple beds within a single stay) requires dedicated stay-segment ledger calculation; `quality:*` and `dietary:*` permission profiles need fine-grained role separation beyond partner admin.

### 3.2 `CLINIC`
- **Fixed & Verified:**
  - [`roster.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/roster.routes.ts): migrated `/api/v1/partner/roster/fees` (`GET`/`POST`/`PUT`) from RAM (`memoryFees`) to RLS-enforced `clinical.consultation_fee_matrices` with proper `operationalPartners`/`operationalOrganizations` FK resolution.
  - [`clinical-workflow.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/clinical-workflow.routes.ts): added `authenticate`, `requirePermission`, `withSecurityContext`, and strict `tenantId` scoping to `/prescription-templates` (`GET`/`POST`/`DELETE`) — unauthenticated access now returns `401`.
  - [`roster.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/roster.routes.ts): migrated `/fees`, `/schedules`, `/leaves`, and `/slots` completely from RAM (`memoryFees`/`memorySchedules`/`memoryLeaves`/`memorySlots`) to PostgreSQL 18 RLS-enforced tables (`consultation_fee_matrices`, `doctor_schedules`, `doctor_leaves`, `opd_slots`); blocking an unknown slot now fails closed `404`.
  - [`public-booking.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/public/public-booking.routes.ts): removed `SELECT id FROM tenants LIMIT 1`, removed ALL 3 cross-tenant `LIMIT 1` fallbacks (`operationalPartners`, `operationalFacilities`, `operationalDepartments`), stopped trusting client-submitted `fee` (now resolved server-side via `priceResolutionEngine.resolveQuote()` with honest `feePending: true` if unconfigured), and stopped returning `201` on patient/encounter DB insert failures (`503`).
  - [`PartnerPlatformShell.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/PartnerPlatformShell.tsx): added `doctor-management` (`Doctors, Roster & Fees`) to the `CLINIC` sidebar and gated standalone `pharmacy-medication` behind `PHARMACY`/`COMBO` profiles.
- **Remaining Honest Backlog:** `OpdChamberPaymentModal.tsx` QR rendering needs live NPCI endpoint wiring.

### 3.3 `PATHOLOGY`
- **Fixed & Verified:**
  - [`LabDiagnosticsService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/LabDiagnosticsService.ts): fixed catalog tariff query to `investigationCatalog.basePrice` (column added in `0080`) and flipped `readBackConfirmed` default from `true` → `false` (`payload.readBackConfirmed === true`).
  - [`LabDiagnosticsRepository.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/LabDiagnosticsRepository.ts): removed hardcoded `'Rahul Kumar'` fallback and fake `'g/dL'` / `'13.5 - 17.5'` reference-range defaults; fixed boolean `fastingRequired` writes (`Boolean(...)` instead of `'TRUE'`/`'FALSE'`); fixed nonexistent `receivedAt` → `receivedInLabAt`.
  - [`PathologyPdfGenerator.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/PathologyPdfGenerator.ts) & [`lab-diagnostics.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/lab-diagnostics.routes.ts): removed hardcoded `NABL CERT: MC-4892-2026` and `FINAL NABL APPROVED` default (`isVerified ?? false`), changed QR verification status from `'NABL_ACCREDITED_OFFICIAL_RECORD'` to `'VERIFIED_CLINICAL_RECORD'`.
  - [`clinical-investigation-service.ts`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/services/clinical-investigation-service.ts): fixed 4 broken frontend API routes/HTTP methods (`/collect-sample`, `/reject`, `PATCH /verify`, `PATCH /review`).
  - [`SerialAnalyzerDriverService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/hardware/SerialAnalyzerDriverService.ts): added strict `COM1`–`COM999` regex and baud-rate allowlist blocking PowerShell command injection.
  - [`PathologyHomeActivityHub.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/PathologyHomeActivityHub.tsx): removed `INITIAL_3PHASE_LIMS_ORDERS` default state and empty-DB fallback (including hardcoded `Deepak Gupta` K+ 6.8 panic row); now displays honest empty state when PostgreSQL has zero orders.
- **Remaining Honest Backlog:** `DirectLabWalkInReportModal.tsx` and `pathology-revenue-service.ts` need full DB wiring; live ASTM/HL7 analyzer hardware integration awaits physical serial/TCP lab equipment.

### 3.4 `PHARMACY`
- **Fixed & Verified:**
  - [`FastPharmacyPosCounterView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/FastPharmacyPosCounterView.tsx): eliminated **double-dispense** bug (now invokes either `onDispenseSubmit` OR `pharmacyManagementService.dispenseMedication`, never both); removed hardcoded tenant/branch fallback UUIDs (`88888888-...`); fixed `creditLimit || 5000` bug to `creditLimit ?? 0` so a `₹0` credit limit does not grant ₹5,000 credit.
  - [`PharmacyManagementRepository.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/PharmacyManagementRepository.ts): removed cross-tenant `doctorProfiles LIMIT 1` lookup, removed billing walk-ins to a random existing patient (`patients LIMIT 1`), and persisted real `paymentMode`, `discountTotal`, and `taxTotal` on pharmacy invoices/payments/receipts.
  - [`pharmacy-management.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/pharmacy-management.routes.ts): added `enforceIdempotency` and forwarded `patientName`, `admissionId`, `billingMode`, `chargeToBill`, `paymentMode`, `discountTotal`, `taxTotal`, and `request.session.branchId` on `POST /dispensations`.
  - [`RealAuthService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/core/RealAuthService.ts): replaced broken `88888888-8888-4888-8888-888888888801` branch UUID (`PLAN_STARTER_ID`) on pharmacist presets with a valid branch UUID (`bbbbbbbb-3333-4bbb-8bbb-bbbbbbbb3301`).
  - [`WholesaleInvoiceIngestionService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/WholesaleInvoiceIngestionService.ts): expanded `INDIAN_STATE_GST_CODES` from 17 to all **36** Indian States/UTs via shared import from `PriceResolutionEngine.ts`.
  - [`FastPharmacyPosCounterView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/FastPharmacyPosCounterView.tsx): eliminated all 4 `INDIAN_PHARMACY_FORMULARY[0]!` silent wrong-drug substitution fallbacks (now alerts unmatched drug names explicitly and never swaps medicines into the dispensing cart).
- **Remaining Honest Backlog:** Pharmacy Khata / Galla / CDSCO / B2B UI services still rely partially on `localStorage` and in-memory Maps (`wholesaleCustomers`, `wholesaleSalesOrders`).

### 3.5 `DIAGNOSTIC_CENTRE`
- **Fixed & Verified:**
  - **RBAC Deadlock Resolved:** [`radiology.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology.routes.ts) now includes `RADIOLOGIST`, `HOD_RADIOLOGIST`, `CONSULTANT_RADIOLOGIST`, `RADIOLOGY_HOD`, `RADIOLOGY_SUPERVISOR`, `PARTNER_ADMIN`; [`RadiologyService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/RadiologyService.ts) `assertRadiologistAuthority()` now includes `DOCTOR`, `CHIEF_MEDICAL_OFFICER`, `CONSULTANT_RADIOLOGIST`, `RADIOLOGY_HOD`.
  - [`partner.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/company/partner.routes.ts): added `radiology:read/write` & `clinical:radiology:*` permissions and mapped `DIAGNOSTIC_CENTRE` → `'DIAGNOSTIC_CENTRE'` (no longer misclassified as `'DIAGNOSTIC_LAB'`).
  - [`radiology-ai.routes.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/routes/partner/radiology-ai.routes.ts): added `requireModuleCommercialAccess('RADIOLOGY_PACS')` and `RADIOLOGIST*` roles (remains fail-closed `503 FEATURE_NOT_CONFIGURED` when external AI endpoint/key absent).
  - [`RadiologyService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/RadiologyService.ts): flipped clinical safety gates to **strictly fail-closed** (MRI metal screening, ionizing pregnancy screening allowing explicit `NEGATIVE`/`NOT_APPLICABLE` while rejecting `POSITIVE`/`PREGNANT`/explicit `false`/missing, renal eGFR >= 30 for contrast), loads persisted `radiology_preparation_records` during `completeStudyAcquisition()`, defaults `isReadyForScan` to `false`, and removed `allowDirectSettlement` Cashier SoD bypass on `billRadiologyOrder()`.
  - [`RadiologyRepository.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/repositories/partner/RadiologyRepository.ts): replaced hardcoded `38.5` min, `1.4` hr, `82.4%` utilization, and `100%` fake KPIs with real computed values or `null` when insufficient data exists.
  - [`RadiologyProcedureCatalogView.tsx`](file:///d:/DOC%20SEARCH/apps/partner-platform/src/components/views/RadiologyProcedureCatalogView.tsx): fixed string `.toFixed(2)` crash risk and replaced `$` with `₹`.
  - [`StaffAdministrationService.ts`](file:///d:/DOC%20SEARCH/apps/api-gateway/src/services/partner/StaffAdministrationService.ts): corrected document codes to `RAD_AERB_ELORA_LICENSE` and `RAD_PCPNDT_CERT`.
  - [`docsearch-pacs-server.mjs`](file:///d:/DOC%20SEARCH/scripts/docsearch-pacs-server.mjs): gated `seedDefaultStudies()` behind non-production `PACS_SEED_DEMO_STUDIES === 'true'`.
  - `RealAuthService.ts`: added `radiology@docsearch.health` dev preset (`RADIOLOGIST`, `DIAGNOSTIC_CENTRE`).
- **Remaining Honest Backlog:** Full PC-PNDT Form F statutory monthly PDF export/register and multi-tenant Orthanc/DCM4CHEE replacement for the standalone Node PACS script remain future enterprise milestones.

---

## 4. Verification Evidence (Exact Measured Results)

### 4.1 Builds, Lint, Bundle Hygiene & Live PostgreSQL 18.4 RLS
| Check | Result |
| :--- | :--- |
| `corepack pnpm --filter @docsearch/database build` | **EXIT 0** |
| `corepack pnpm --filter @docsearch/api-gateway build` | **EXIT 0** |
| `corepack pnpm --filter @docsearch/partner-platform build` | **EXIT 0** (`dist/bundle` built cleanly) |
| `apps/partner-platform/dist/bundle` `*.map` count | **`0`** (zero source maps in production bundle) |
| ESLint `--max-warnings=0` across all modified/new files | **EXIT 0** (0 errors, 0 warnings) |
| Live PG 18.4 Migration `0080` execution | **28 statements applied**, `COMMIT` OK |
| Live PG 18.4 `FORCE ROW LEVEL SECURITY` (`partner_terms_policies`, `partner_terms_versions`, `terms_acceptance_records`) | `relrowsecurity=true`, `relforcerowsecurity=true`, zero-context `docsearch_app` read = **`0` rows**, HMAC-signed context query OK |

### 4.2 Automated Test Suites (115 / 115 PASS across 11 Executed Suites)
| Test Suite | Result |
| :--- | :--- |
| `five-partner-multicity-rates-terms.test.mjs` *(NEW — incl. clone/CSV/approve/roster/no-fallback checks)* | **8 / 8 PASS** |
| `radiology-pacs-vertical-slice.test.mjs` | **15 / 15 PASS** |
| `lab-diagnostics-vertical-slice.test.mjs` | **13 / 13 PASS** |
| `pharmacy-management-vertical-slice.test.mjs` | **11 / 11 PASS** |
| `inpatient-adt-vertical-slice.test.mjs` | **9 / 9 PASS** |
| `billing-tpa-insurance-vertical-slice.test.mjs` | **7 / 7 PASS** |
| `commercial-pricing-tax-engine.test.mjs` | **6 / 6 PASS** |
| `multi-dept-cashier-patient-billing.test.mjs` | **5 / 5 PASS** |
| `opd-consultation-to-pharmacy-dispense.test.mjs` | **8 / 8 PASS** |
| `clinical-to-cash-persistence.test.mjs` | **11 / 11 PASS** |
| `security-hardening-remediation.test.mjs` | **22 / 22 PASS** |
| *Note: `p1-rbac-remediation.test.mjs`* | **Not executed against live server** (expects `http://127.0.0.1:4000` already listening; returned HTTP `0` in offline test run). |

---

## 5. Market-Leader Roadmap (Wave 2 Completed + Remaining External/Enterprise Items)

- **Completed in Wave 2 ("yes proceed"):**
  1. **Multi-Branch Rate Inheritance, Bulk CSV Import & Maker-Checker Approval:** Added `POST /rate-cards/price-lists/:id/clone` (`parentPriceListId` + multiplier), `POST /rate-cards/price-lists/:id/import-csv` (strict numeric validation + honest unmatched/error report), and `POST /rate-cards/price-lists/:id/approve` (maker-checker `approvedBy`/`approvedAt`), wired into `PartnerRatesAndTermsView.tsx`.
  2. **Patient-Safety UI Fallback Elimination:** Removed all 4 `INDIAN_PHARMACY_FORMULARY[0]!` wrong-drug swaps, removed `INITIAL_3PHASE_LIMS_ORDERS` fake `Deepak Gupta` panic queue default/fallback, and clearly badged `LiveIcuTelemetryCodeBlueView.tsx` as simulated training preview.
  3. **Clinic DB & Public Booking Hardening:** Migrated `roster.routes.ts` (`schedules`/`leaves`/`slots`) to PostgreSQL 18 RLS tables, removed cross-tenant `LIMIT 1` fallbacks and client-trusted `fee` from `public-booking.routes.ts`, added `doctor-management` to `CLINIC` sidebar, and gated standalone `pharmacy-medication`.
- **Completed in Wave 3 (PG 18 Persistence, PC-PNDT Form F PDF, Statutory Readiness, Orthanc PACS Kit & Tunnel Diagnostic):**
  1. **Migration `0081` Applied on Live PostgreSQL 18.4:** `packages/database/migrations/0081_galla_wholesale_pcpndt_persistence.sql` applied; `rowsecurity: true`, `relforcerowsecurity: true`, and `NO_CTX_* = 0` verified under the non-superuser app role across all 6 tables (`pharmacy_galla_handovers`, `pharmacy_wholesale_customers`, `pharmacy_wholesale_sales_orders`, `pcpndt_form_f_records`, `pharmacy_customer_khata`, `pharmacy_khata_ledger`).
  2. **Wholesale Maps → PG 18 & Khata/Galla Hardening + Server Sync:** Replaced RAM `Map` storage in `WholesaleInvoiceIngestionService.ts` (`wholesaleCustomers`, `wholesaleSalesOrders`) with PG 18 RLS queries + atomic `FOR UPDATE` stock dispatch. Hardened all 5 Khata routes in `pharmacy-management.routes.ts` with `withSecurityContext`, `FOR UPDATE` row locking, Zod validation, explicit `crypto.randomUUID()` IDs, and honest `400`/`404`/`500` errors. Added `pharmacy-galla.routes.ts` (server-authoritative cash count & discrepancy) and non-blocking async server-sync methods to `pharmacy-credit-khata-service.ts`, `pharmacy-revenue-galla-service.ts`, `PharmacyCustomerKhataDeskView.tsx`, `KhataPaymentCollectionModal.tsx`, and `PharmacyRevenueGallaDeskView.tsx`.
  3. **PC-PNDT Form F Register & Binary PDF Export:** Added `PcpndtFormFPdfGenerator.ts` (`%PDF-1.4` single Form F & monthly District Authority register), `pcpndt.routes.ts` (blocks finalization without all 3 mandatory declarations), and `PcpndtFormFComplianceView.tsx` mounted in `RadiologyDomainManager.tsx`.
  4. **Statutory Integrations Readiness & Orthanc DICOMweb PACS:** Added `OrthancDicomWebClient.ts` + `statutory-integrations.routes.ts` (`/integrations/statutory-readiness` returns boolean `configured` + missing env var **names only**, never secret values; `/radiology/pacs/studies` fails closed `503 SERVICE_UNAVAILABLE` with `PACS_NOT_CONFIGURED` when `ORTHANC_BASE_URL` unset), `infra/pacs/docker-compose.orthanc.yml`, `infra/pacs/orthanc.json.template`, and empty placeholder env keys in `.env.example`.
  5. **Cloudflare Tunnel `1033` Tooling & Diagnostic:** Added `infra/cloudflare/config.yml.template` and read-only `scripts/check-docsearch-tunnel.ps1`. Executed check: `cloudflared.exe` v2026.10.2 found (`ACTIVE_PROCESSES=6`), `127.0.0.1:4000 listening = False`, `127.0.0.1:5173 listening = False`.
  6. **Wave 3 Verified Results:** `@docsearch/database`, `@docsearch/api-gateway`, and `@docsearch/partner-platform` built cleanly (`0` errors; `BUNDLE_DIR_MAPS=0` in `dist/bundle`); ESLint `--max-warnings=0` exited `0` on all 15 Wave 3 files; **76 / 76 PASS** across `wave3-galla-wholesale-pcpndt-pacs` (`5/5`), `five-partner-multicity-rates-terms` (`8/8`), `pharmacy-management-vertical-slice` (`11/11`), `wholesale-invoice-validation` (`15/15`), `radiology-pacs-vertical-slice` (`15/15`), and `security-hardening-remediation` (`22/22`); `phase9-pharmacy-retail-wholesale` **26 / 27 PASS** (all wholesale B2B customer/order/allocate/dispatch tests passed against PG 18; test `7.1` rejected its pre-existing hardcoded `expiryDate: '2027-01-01T00:00:00Z'` against system date `2027-01-02`).
- **Remaining External-Only Prerequisites (Cannot Be Faked in Code):**
  1. Supply live provider credentials in `.env` / secret manager (never committed to Git): NHA ABDM (`ABDM_BASE_URL`, `ABDM_CLIENT_ID`, `ABDM_CLIENT_SECRET`, `ABDM_CM_ID`), NHCX (`HCX_BASE_URL`, `HCX_PARTICIPANT_CODE`, `HCX_AUTH_TOKEN`), PM-JAY TMS (`PMJAY_TMS_BASE_URL`, `PMJAY_TMS_API_KEY`), GST IRP (`GST_IRP_BASE_URL`, `GST_IRP_AUTH_TOKEN`), Meta WhatsApp, and SMTP.
  2. Deploy the provided `infra/pacs/docker-compose.orthanc.yml` with real `ORTHANC_PASSWORD` / `ORTHANC_DB_PASSWORD`, set `ORTHANC_BASE_URL`, and connect physical modality AE Titles.
  3. Start DocSearch API (`4000`) and frontend (`5173`), then run `cloudflared.exe tunnel run --token <DOCSEARCH_TUNNEL_TOKEN>` (for tunnel `da4fc34a-50ea-42d2-8ff3-1e218a2a97d6`) locally to clear HTTP `530` (`Error 1033`) on `https://docsearch.dpdns.org/`.
  4. Optional follow-on product items: pro-rata multi-bed transfer segment billing, live `OpdChamberPaymentModal.tsx` NPCI QR wiring, and full removal of offline `localStorage` fallback caches once hospitals run exclusively online.
