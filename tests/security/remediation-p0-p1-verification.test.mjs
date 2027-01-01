import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { buildApp } from '../../apps/api-gateway/dist/app.js';
import { signJwt } from '../../packages/auth/dist/index.js';
import { ensureDatabaseReady } from '../../packages/database/dist/index.js';
import { EwanAssistantService } from '../../apps/api-gateway/dist/services/ai/EwanAssistantService.js';
import { NhaAbdmClient } from '../../apps/api-gateway/dist/services/partner/NhaAbdmClient.js';
import { AbdmGatewayService } from '../../apps/api-gateway/dist/services/partner/AbdmGatewayService.js';
import { MetaWhatsAppClient } from '../../apps/api-gateway/dist/services/partner/MetaWhatsAppClient.js';
import { threeWayPoMatchingService } from '../../apps/api-gateway/dist/services/supply-chain/ThreeWayPoMatchingService.js';
import { antibiogramCdssService } from '../../apps/api-gateway/dist/services/clinical/AntibiogramCdssService.js';
import { sepsisDeteriorationSentinelService } from '../../apps/api-gateway/dist/services/clinical/SepsisDeteriorationSentinelService.js';

import { env } from '../../apps/api-gateway/dist/config/env.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TEST_TENANT = '11111111-1111-4111-8111-111111111111';

function makeAuthHeaders(roles = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HOSPITAL_ADMIN', 'DOCTOR', 'FINANCE_MANAGER', 'PHARMACIST']) {
  const token = signJwt(
    {
      sub: '00000000-0000-4000-8000-000000000099',
      sessionId: 'sess-remediation-verify-01',
      email: 'verify@docsearch.test',
      tenantId: TEST_TENANT,
      branchId: TEST_TENANT,
      roles,
      permissions: ['*'],
      isSuperAdmin: roles.includes('SUPER_ADMIN')
    },
    { secret: env.JWT_SECRET, expiresInSeconds: 900, issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
  );
  return { Authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

test('Static UI/Client verification: zero DEFAULT/INITIAL mocks or plaintext PHI localStorage', () => {
  const uiChecks = [
    ['apps/partner-platform/src/components/clinical/OperationTheatreManagerView.tsx', ['secureFetch', '/api/v1/partner/ot/schedules'], ['DEFAULT_CASES']],
    ['apps/partner-platform/src/components/clinical/InpatientBedManagementBoard.tsx', ['secureFetch', '/api/v1/partner/inpatient/beds'], ['DEFAULT_BEDS']],
    ['apps/company-platform/src/components/billing/GstEInvoicingReconcilerView.tsx', ['secureFetch', '/api/v1/company/finance/gst-invoices'], ['INITIAL_INVOICES', 'fakeIrn', 'Math.random()']],
    ['apps/company-platform/src/components/billing/TpaInsuranceClaimsSettlementView.tsx', ['secureFetch', '/api/v1/company/finance/factoring/claims'], ['INITIAL_CLAIMS', '₹ 42,80,000']],
    ['apps/partner-platform/src/components/clinical/Bedside5RightsEmarScannerView.tsx', ['secureFetch', '/api/v1/partner/inpatient/admissions'], ['DEFAULT_SCHEDULED_ORDERS', "localStorage.setItem('docsearch_emar_orders'"]],
    ['apps/partner-platform/src/services/offline-sync-service.ts', ['indexedDB', 'tickHlc', 'AES-GCM'], ['Math.random()', "localStorage.setItem('docsearch_offline_tokens'", "localStorage.setItem('docsearch_offline_receipts'"]]
  ];
  for (const [rel, mustHave, mustNotHave] of uiChecks) {
    const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const s of mustHave) {
      assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
    }
    for (const bad of mustNotHave) {
      assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }
  }
});

test('Service-level fail-closed checks: Ewan HMAC, ABDM X-CM-ID/fallback, Meta WhatsApp', async () => {
  const prevRz = process.env['RAZORPAY_WEBHOOK_SECRET'];
  const prevLic = process.env['LICENSE_HMAC_SECRET'];
  const prevNode = process.env['NODE_ENV'];
  const prevSim = process.env['ALLOW_DEV_SIMULATION'];
  const prevCm = process.env['ABDM_CM_ID'];
  const prevAbdmId = process.env['ABDM_CLIENT_ID'];
  const prevAbdmSec = process.env['ABDM_CLIENT_SECRET'];

  try {
    delete process.env['RAZORPAY_WEBHOOK_SECRET'];
    delete process.env['LICENSE_HMAC_SECRET'];
    const ewan = new EwanAssistantService();
    assert.throws(() => ewan.signRenewalPayment('ord_1', 'pay_1'), /not configured|required/i, 'Ewan MUST fail closed when HMAC secret missing');

    process.env['NODE_ENV'] = 'production';
    delete process.env['ALLOW_DEV_SIMULATION'];
    delete process.env['ABDM_CM_ID'];
    delete process.env['ABDM_CLIENT_ID'];
    delete process.env['ABDM_CLIENT_SECRET'];
    const nha = new NhaAbdmClient();
    assert.equal(nha.isConfigured(), false, 'NhaAbdmClient must report unconfigured in prod without ABDM_CM_ID/creds');
    assert.throws(() => nha.getCmId(), /ABDM_CM_ID/);

    const abdm = new AbdmGatewayService();
    await assert.rejects(
      () => abdm.verifyAadhaarOtp(TEST_TENANT, TEST_TENANT, 'u1', { txnId: 't1', otp: '123456', patientName: 'Test' }),
      /not configured/i,
      'AbdmGatewayService must throw 503 when unconfigured in prod'
    );

    const wa = new MetaWhatsAppClient();
    const waRes = await wa.sendTextMessage('9876543210', 'hello');
    assert.equal(waRes.success, false);
    assert.equal(waRes.mode, 'NOT_CONFIGURED');
  } finally {
    if (prevRz !== undefined) process.env['RAZORPAY_WEBHOOK_SECRET'] = prevRz; else delete process.env['RAZORPAY_WEBHOOK_SECRET'];
    if (prevLic !== undefined) process.env['LICENSE_HMAC_SECRET'] = prevLic; else delete process.env['LICENSE_HMAC_SECRET'];
    if (prevNode !== undefined) process.env['NODE_ENV'] = prevNode; else delete process.env['NODE_ENV'];
    if (prevSim !== undefined) process.env['ALLOW_DEV_SIMULATION'] = prevSim; else delete process.env['ALLOW_DEV_SIMULATION'];
    if (prevCm !== undefined) process.env['ABDM_CM_ID'] = prevCm; else delete process.env['ABDM_CM_ID'];
    if (prevAbdmId !== undefined) process.env['ABDM_CLIENT_ID'] = prevAbdmId; else delete process.env['ABDM_CLIENT_ID'];
    if (prevAbdmSec !== undefined) process.env['ABDM_CLIENT_SECRET'] = prevAbdmSec; else delete process.env['ABDM_CLIENT_SECRET'];
  }
});

test('HTTP route-level fail-closed verification + PG 18 persistence checks', async () => {
  await ensureDatabaseReady();
  const app = await buildApp();
  const headers = makeAuthHeaders();

  try {
    // 1. Radiology AI returns 503 when unconfigured
    const rad = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/radiology-ai/analyze-scan',
      headers,
      payload: { studyUid: 'ST-1', modality: 'CR', patientUhId: 'UHID-1', patientName: 'Real Test' }
    });
    assert.equal(rad.statusCode, 503, `radiology-ai expected 503, got ${rad.statusCode}: ${rad.body}`);
    assert.ok(!rad.body.includes('Pneumothorax'), 'Must never return fake pneumothorax finding');

    // 2. NHCX returns 503 when unconfigured
    const nhcx = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/insurance/nhcx/pre-auth/initiate',
      headers,
      payload: {
        patientUhId: 'UHID-1',
        patientName: 'Real Test',
        payerName: 'Insurer',
        policyNumber: 'POL-1',
        primaryDiagnosisCode: 'J06.9',
        procedurePlanned: 'Observation',
        estimatedAmount: 50000
      }
    });
    assert.equal(nhcx.statusCode, 503, `nhcx expected 503, got ${nhcx.statusCode}: ${nhcx.body}`);
    assert.ok(!nhcx.body.includes('PRE_AUTH_APPROVED'));

    // 3. PM-JAY beneficiary verify returns 503 when unconfigured
    const pmjay = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pmjay/beneficiary/verify',
      headers,
      payload: { goldenCardId: 'PMJAY-TEST-1' }
    });
    assert.equal(pmjay.statusCode, 503, `pmjay expected 503, got ${pmjay.statusCode}: ${pmjay.body}`);
    assert.ok(!pmjay.body.includes('Chhote Lal'));

    // 4. GST IRP submit returns 503 when unconfigured
    const gst = await app.inject({
      method: 'POST',
      url: '/api/v1/company/finance/gst-invoices/inv-test-1/submit-irp',
      headers
    });
    assert.equal(gst.statusCode, 503, `gst submit-irp expected 503, got ${gst.statusCode}: ${gst.body}`);

    // 5. Smart ICU rejects missing/invalid vitals with 400
    const icuBad = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/smart-icu/telemetry/ingest',
      headers,
      payload: { bedNumber: 'ICU-1' }
    });
    assert.equal(icuBad.statusCode, 400, `smart-icu missing vitals expected 400, got ${icuBad.statusCode}`);
    assert.ok(!icuBad.body.includes('Gurdeep'));

    // 6. Generic arbitrage returns matched: false with null generic pricing (no fake 70% savings)
    const gen = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/generic-arbitrage/substitute',
      headers,
      payload: { items: [{ brandName: 'ZZZ_NONEXISTENT_MOLECULE_999', quantity: 2 }] }
    });
    assert.equal(gen.statusCode, 200, `generic-arbitrage expected 200, got ${gen.statusCode}: ${gen.body}`);
    const genBody = JSON.parse(gen.body);
    assert.equal(genBody.data.items[0].matched, false);
    assert.equal(genBody.data.items[0].genericCost, null);
    assert.equal(genBody.data.items[0].savingsPct, null);

    // 7. Prometheus /metrics endpoint exposes real counters
    const metrics = await app.inject({ method: 'GET', url: '/metrics' });
    assert.equal(metrics.statusCode, 200);
    assert.ok(metrics.body.includes('docsearch_http_requests_total'));

    // 8. Patient Parchi OCR returns 503 when unconfigured
    const ocr = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/prescriptions/upload',
      headers: {
        Authorization: `Bearer ${signJwt(
          {
            sub: '00000000-0000-4000-8000-000000000077',
            sessionId: 'sess-pat-verify',
            email: 'pat@docsearch.test',
            tenantId: TEST_TENANT,
            roles: ['PATIENT'],
            permissions: [],
            phone: '9876543210'
          },
          { secret: env.JWT_SECRET, expiresInSeconds: 900, issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE }
        )}`,
        'content-type': 'application/json'
      },
      payload: { imageBase64: 'AAAA', mimeType: 'image/jpeg', consentAccepted: true }
    });
    assert.ok([401, 503].includes(ocr.statusCode), `patient OCR expected 503 (or 401 if separate patient token signer), got ${ocr.statusCode}`);
    assert.ok(!ocr.body.includes('Alok Sharma'), 'Must never return hardcoded Dr. Alok Sharma OCR mock');

    // 8b. Wave 2 checks: KMS envelope fail-closed in prod, Executive honesty, GodMode NABH/geospatial, Public Marketplace, Cart Recovery
    const { encryptEnvelopeField } = await import('../../packages/shared-core/dist/security/envelope-encryption.js');
    const prevNodeEnv = process.env['NODE_ENV'];
    const prevKms = process.env['DOCSEARCH_KMS_MASTER_KEY'];
    try {
      process.env['NODE_ENV'] = 'production';
      delete process.env['DOCSEARCH_KMS_MASTER_KEY'];
      assert.throws(() => encryptEnvelopeField('secret-clinical-note'), /DOCSEARCH_KMS_MASTER_KEY/, 'Envelope encryption MUST fail closed in prod without KMS key');
    } finally {
      if (prevNodeEnv !== undefined) process.env['NODE_ENV'] = prevNodeEnv; else delete process.env['NODE_ENV'];
      if (prevKms !== undefined) process.env['DOCSEARCH_KMS_MASTER_KEY'] = prevKms; else delete process.env['DOCSEARCH_KMS_MASTER_KEY'];
    }

    const nabhRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company/godmode/audit/nabh-binder/compile',
      headers,
      payload: { tenantId: TEST_TENANT, tenantName: 'Verify Clinic' }
    });
    assert.equal(nabhRes.statusCode, 200);
    assert.ok(!nabhRes.body.includes('245.80') && !nabhRes.body.includes('PASS_ZERO_GROWTH_BI_VIAL_OK') && !nabhRes.body.includes('99.2%_CALIBRATED'));
    assert.ok(nabhRes.body.includes('SELF_ASSESSMENT_ONLY_NOT_ACCREDITED'));

    const geoRes = await app.inject({
      method: 'GET',
      url: '/api/v1/company/godmode/geospatial/nodes',
      headers
    });
    assert.equal(geoRes.statusCode, 200);
    assert.ok(!geoRes.body.includes('Apollo Indraprastha Center') && !geoRes.body.includes('active5gAmbulances":3'));

    const mktRes = await app.inject({
      method: 'GET',
      url: '/api/v1/public/marketplace/doctors'
    });
    assert.equal(mktRes.statusCode, 200, `public/marketplace/doctors expected 200, got ${mktRes.statusCode}: ${mktRes.body}`);
    const mktJson = JSON.parse(mktRes.body);
    assert.equal(mktJson.source, 'POSTGRESQL_LIVE');
    assert.ok(!mktRes.body.includes('Dr. Vikram Malhotra'));

    const cartRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/care-passes/abandoned-cart-recovery',
      headers,
      payload: { patientPhone: '9876543210' }
    });
    assert.ok([501, 503].includes(cartRes.statusCode), `abandoned-cart-recovery expected 503/501, got ${cartRes.statusCode}`);
    assert.ok(!cartRes.body.includes('SIMULATED_LOCAL_DISPATCH'));

    // Wave 2 static honesty check on critical clinical/public UIs
    const wave2UiChecks = [
      ['apps/patient-app/src/components/PaperParchiScannerModal.tsx', ['/api/v1/patient/prescriptions/upload', 'consentAccepted'], ['Med-PaLM 2', 'Fortis Escorts', 'Dr. A. K. Banerjee']],
      ['apps/partner-platform/src/components/views/RadiologyAiHeatmapTriageView.tsx', ['secureFetch', 'RADIOLOGY_AI_ENDPOINT'], ['Pneumothorax 98.7%', 'Subdural Bleed 97.4%', 'VisionGemma-Rad-v4', 'Rameshwar Dayal']],
      ['apps/landing-page/src/components/LiveEmergencyBedRadarWidget.tsx', ['tel:112', 'tel:108'], ['MOCK_HOSPITALS_BY_CITY', 'Fortis Escorts']],
      ['apps/landing-page/src/components/MeritDoctorMarketplaceModal.tsx', ['/api/v1/public/marketplace/doctors'], ['MOCK_DOCTORS', 'Bookings Boost']],
      ['apps/company-platform/src/components/supply-chain/ThreeWayPoMatchingEngineView.tsx', ['/api/v1/supply-chain/matching/discrepancies'], ['INITIAL_DISCREPANCIES', '94.8%']],
      ['apps/company-platform/src/components/ai/AiHallucinationBenchmarkView.tsx', ['Not Measured'], ['0.038%', 'CMO Certified']],
      ['apps/company-platform/src/components/ai/AiDrugInteractionMatrixView.tsx', ['INSUFFICIENT DATA'], ["id: 'DDI-CUSTOM'", '100% Prescription Hard-Stop Active']],
      ['apps/company-platform/src/components/analytics/NaturalLanguageBiQueryModal.tsx', ['PostgreSQL 18'], ['db.tenants.aggregate', 'Apollo Delhi']],
      ['apps/company-platform/src/components/crm/AiWhatsAppEngagementBroadcasterView.tsx', ['META_WA_ACCESS_TOKEN'], ['99.8%', '97.4%']],
      ['apps/partner-platform/src/components/views/InstantNhcxAutoAdjudicationView.tsx', ['/api/v1/partner/insurance/nhcx/pre-auth/initiate'], ['nhcx_settled_claims', 'PAYMENT_RECEIVED']]
    ];
    for (const [rel, mustHave, mustNotHave] of wave2UiChecks) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const s of mustHave) assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
      for (const bad of mustNotHave) assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }

    // 8c. Wave 3 checks: MFA prod fail-closed, DoubleEntry rollback/throw, ExecutiveMis no fake seed, NMC no fake doctors, Quality no hardcoded 100%
    const { MfaService } = await import('../../apps/api-gateway/dist/services/security/MfaService.js');
    const { DoubleEntryAccountingService } = await import('../../apps/api-gateway/dist/services/finance/DoubleEntryAccountingService.js');
    const { ExecutiveMisRepository } = await import('../../apps/api-gateway/dist/repositories/partner/ExecutiveMisRepository.js');
    const { NmcPhysicianVerificationService } = await import('../../apps/api-gateway/dist/services/compliance/NmcPhysicianVerificationService.js');
    const { QualityInfectionRepository } = await import('../../apps/api-gateway/dist/repositories/partner/QualityInfectionRepository.js');

    const prevNodeW3 = process.env['NODE_ENV'];
    const prevSimW3 = process.env['ALLOW_DEV_SIMULATION'];
    try {
      delete process.env['ALLOW_DEV_SIMULATION'];
      process.env['NODE_ENV'] = 'test';

      // ExecutiveMisRepository without ALLOW_DEV_SIMULATION must NOT seed fake Apex hospital
      const misRepo = new ExecutiveMisRepository();
      const misSnap = await misRepo.getCommandSnapshot('11111111-1111-4111-8111-111111111111', null);
      assert.equal(misSnap.totalBeds, 0, 'ExecutiveMisRepository must not fabricate 450 beds');
      assert.ok(!misSnap.hospitalName.includes('Apex Multi-Specialty'), 'Must not fabricate Apex hospital name');
      const misBilling = await misRepo.getDepartmentWiseBilling('11111111-1111-4111-8111-111111111111');
      assert.equal(misBilling.length, 0);

      // NmcPhysicianVerificationService must NOT return fake Dr. Rohan Sethi or auto-verify
      const nmcSvc = new NmcPhysicianVerificationService();
      assert.equal(nmcSvc.listPhysicians().length, 0);
      const nmcLookup = nmcSvc.verifyPhysician('DMC-44120');
      assert.equal(nmcLookup.found, false);
      const nmcReg = nmcSvc.registerDoctorVerification({
        registrationNumber: 'TEST-REG-001',
        stateMedicalCouncil: 'DMC_DELHI',
        doctorFullName: 'Pending Review Doctor',
        fatherName: 'N/A',
        gender: 'OTHER',
        dateOfBirth: '1990-01-01',
        yearOfRegistration: 2020,
        primaryQualification: 'MBBS',
        primaryUniversity: 'Test Univ',
        primaryPassingYear: 2019
      });
      assert.equal(nmcReg.verificationStatus, 'UNREGISTERED');
      assert.notEqual(nmcReg.disciplinaryStatus, 'CLEAR');

      // QualityInfectionRepository must return null rates (never 100%) and empty standards
      const qualRepo = new QualityInfectionRepository();
      const qualMetrics = await qualRepo.getOverviewMetrics('11111111-1111-4111-8111-111111111111', null);
      assert.equal(qualMetrics.handHygieneCompliancePct, null);
      assert.equal(qualMetrics.environmentalSwabPassPct, null);
      assert.equal(qualMetrics.overallNabhScorePct, null);
      const qualStds = await qualRepo.getStandards('11111111-1111-4111-8111-111111111111', null);
      assert.equal(qualStds.length, 0);

      // DoubleEntryAccountingService must throw and roll back RAM journal on DB insert failure
      const acct = new DoubleEntryAccountingService();
      const failingTx = {
        insert: () => ({
          values: async () => {
            throw new Error('simulated DB outage');
          }
        })
      };
      await assert.rejects(
        () =>
          acct.postJournalEntry(
            {
              tenantId: TEST_TENANT,
              partnerId: TEST_TENANT,
              organizationId: TEST_TENANT,
              branchId: TEST_TENANT,
              sourceReferenceType: 'PAYMENT',
              sourceReferenceId: 'pay-fail-1',
              actorId: 'usr-1',
              lines: [
                { accountCode: '1010_CASH_ON_HAND', debit: 100, credit: 0, description: 'Debit' },
                { accountCode: '1200_ACCOUNTS_RECEIVABLE', debit: 0, credit: 100, description: 'Credit' }
              ]
            },
            failingTx
          ),
        /could not be persisted/i
      );

      // MfaService must fail closed in production on non-UUID / missing DB (no silent enabled:false bypass)
      const mfaSvc = new MfaService();
      const { env: apiEnv } = await import('../../apps/api-gateway/dist/config/env.js');
      const prevEnvNode = apiEnv.NODE_ENV;
      try {
        apiEnv.NODE_ENV = 'production';
        await assert.rejects(
          () => mfaSvc.isMfaEnabled('non-uuid-user'),
          /verified database connection|UUID/i
        );
      } finally {
        apiEnv.NODE_ENV = prevEnvNode;
      }
    } finally {
      if (prevNodeW3 !== undefined) process.env['NODE_ENV'] = prevNodeW3; else delete process.env['NODE_ENV'];
      if (prevSimW3 !== undefined) process.env['ALLOW_DEV_SIMULATION'] = prevSimW3; else delete process.env['ALLOW_DEV_SIMULATION'];
    }

    const wave3UiChecks = [
      ['apps/patient-app/src/components/family/FamilyHealthCircleManagerModal.tsx', ['useState<FamilyCircleMember[]>([])'], ['DEFAULT_FAMILY_CIRCLE', '91-8765-4321-9876', "sessionStorage.setItem('docsearch_family_circle'"]],
      ['apps/patient-app/src/components/PaperlessPreArrivalIntakeModal.tsx', ['ocrNotice'], ['Vikramaditya Sharma', 'HDFC-SEC-2026-88410', 'PMJAY-GOLD-2026-99120', '91-8822-4411-9012@abdm']],
      ['apps/partner-platform/src/components/common/AbdmScanAndShareModal.tsx', ['HFR ID: Not Configured'], ['IN0710001892', 'Amitabh Sen', 'NHA MILESTONE 1 CERTIFIED', '91-0000-0000-0000']],
      ['apps/partner-platform/src/components/dialogs/ProcessScanAndShareDialog.tsx', ['Clear Form'], ['91-7721-1122-3344', 'Rajesh Patil']],
      ['apps/partner-platform/src/components/dialogs/PrintableDischargeSummaryModal.tsx', ['VERIFY ON PROFILE'], ['NABH ACCREDITED • REG: HOSP-2026-904']],
      ['apps/partner-platform/src/components/dialogs/PrintableOpdTokenSlipModal.tsx', ['Credentials Required'], ['NABH Accredited • ABDM Integrated']],
      ['apps/partner-platform/src/components/HospitalHomeActivityHub.tsx', ['Quality Self-Assessment Mode'], ['NABH Accredited']],
      ['apps/partner-platform/src/components/views/DynamicUpiInvoiceView.tsx', ['UNCONFIGURED'], ['07AAAAA0000A1Z5', 'NABH Accredited']],
      ['apps/partner-platform/src/components/views/ExecutiveCommandCenterOverviewView.tsx', ['Pending Live Sync'], ['ABDM Certified Level 3 HMIS', '1,418 of 1,505']],
      ['apps/company-platform/src/components/ai/AiClinicalPlaygroundView.tsx', ['SIMULATED_LOCAL_FIXTURE'], ['Med-PaLM 2 Clinical', 'GPT-4o-Med Active']],
      ['apps/company-platform/src/components/compliance/NabhNmcComplianceMatrixView.tsx', ['External Accreditation Pending'], ['99.8% Pass', '100% Verified']],
      ['apps/company-platform/src/components/executive/AbdmNationalHealthStackConsoleView.tsx', ['External NHA Cert Pending'], ['100% NHA ABDM Certified']],
      ['apps/company-platform/src/components/executive/CommandCenterDetailModal.tsx', ['No SLA Guarantee'], ['99.98% SLA threshold']],
      ['apps/company-platform/src/utils/clientExecutiveBoardPdf.ts', ['Pre-Pilot Build'], ['SOC2 Type II Certified', 'Zero Security Breaches in 365 Days']],
      ['apps/company-platform/src/utils/roleProfileResolver.ts', ['SELF-DECLARED PROFILE'], ['MMC-78291-B', '50200084920192', 'Dr. R. K. Tata']],
      ['apps/partner-platform/src/utils/roleProfileResolver.ts', ['SELF-DECLARED PROFILE'], ['DR. VIKRAM KUMAR', '47684', 'MD. SANJAR ALAM']],
      ['apps/landing-page/src/components/DocSearchLandingPage.tsx', ['Creds Required'], ['NABL ISO 15189 Certified Lab', '91-4421-8890-7714']]
    ];
    for (const [rel, mustHave, mustNotHave] of wave3UiChecks) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const s of mustHave) assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
      for (const bad of mustNotHave) assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }

    // 8d. Wave 4 checks: TPA factoring no hardcoded secret, RAM growth services empty/fail-closed, PublicReportVerificationView honest, Lab repo clean, zero Math.random in key repos
    const { TpaClaimFactoringService } = await import('../../apps/api-gateway/dist/services/finance/TpaClaimFactoringService.js');
    const { AiChurnRadarService } = await import('../../apps/api-gateway/dist/services/growth/AiChurnRadarService.js');
    const { DoctorAffiliateLoopService } = await import('../../apps/api-gateway/dist/services/growth/DoctorAffiliateLoopService.js');
    const { MicroAddonMarketplaceService } = await import('../../apps/api-gateway/dist/services/company/MicroAddonMarketplaceService.js');

    const tpaSvc = new TpaClaimFactoringService();
    assert.equal(tpaSvc.listClaims().length, 0, 'TPA factoring must not seed fake claims');
    const churnSvc = new AiChurnRadarService();
    assert.equal(churnSvc.getDormancyAlerts().length, 0, 'AiChurnRadarService must not seed fake doctors');
    const affSvc = new DoctorAffiliateLoopService();
    assert.equal(affSvc.getAffiliatesList().length, 0, 'DoctorAffiliateLoopService must not seed fake UPI affiliates');
    assert.throws(() => affSvc.processBatchPayout(), /not configured/i, 'Affiliate payout must fail closed without RazorpayX');
    const addonSvc = new MicroAddonMarketplaceService();
    assert.ok(addonSvc.getCatalog().every((c) => c.includedInFreeLaunch && c.activeSubscriberCount === 0));

    const wave4StaticChecks = [
      ['apps/api-gateway/src/services/finance/TpaClaimFactoringService.ts', ['FACTORING_SIGN_SECRET'], ['docsearch-factoring-vault-2026', 'Kishore Kumar']],
      ['apps/api-gateway/src/repositories/partner/LabDiagnosticsRepository.ts', ['Unassigned Physician'], ['Dr. Rajesh Sharma, MD', '} catch {}']],
      ['apps/api-gateway/src/repositories/partner/BillingManagementRepository.ts', ['crypto.random'], ['Math.random()']],
      ['apps/api-gateway/src/repositories/partner/ClinicalWorkflowRepository.ts', ['crypto.random'], ['Math.random()']],
      ['apps/api-gateway/src/repositories/partner/PharmacyManagementRepository.ts', ['crypto.random'], ['Math.random()']],
      ['apps/partner-platform/src/components/views/PublicReportVerificationView.tsx', ['UNVERIFIED PREVIEW'], ['OFFICIALLY VERIFIED DIAGNOSTIC REPORT', 'MC-4892', 'Dr. Shalini Deshmukh']],
      ['apps/partner-platform/src/components/views/InvestigationResultView.tsx', ['See Lab Profile'], ['NMC-MCI-2018-847291', 'SHA256:8f4a1c']],
      ['apps/partner-platform/src/components/views/InvestigationProcessingView.tsx', ['NO LIVE ANALYZER FEED'], ['ACTIVE & VERIFIED', 'CV 1.8%']],
      ['apps/partner-platform/src/components/views/NhcxClaimsWorkbenchView.tsx', ['data-preview-only="true"'], ['IRDAI / NHA Gateway Active', '3-Min SLA Guaranteed']],
      ['apps/partner-platform/src/components/views/SmartIcuDeteriorationRadarView.tsx', ['data-preview-only="true"'], ['Apollo Smart ICU Benchmark']],
      ['apps/partner-platform/src/components/views/CorporateB2bHealthDeskView.tsx', ['data-preview-only="true"'], []],
      ['apps/partner-platform/src/components/views/ReferringDoctorLedgerView.tsx', ['data-preview-only="true"'], []],
      ['apps/partner-platform/src/components/views/SurgicalCareConciergeView.tsx', ['data-preview-only="true"'], []],
      ['apps/partner-platform/src/components/views/AbdmMilestoneSandboxSimulatorView.tsx', ['PREVIEW ONLY'], ['successfully minted with NHA ABDM Registry', '91-8765-4321-0987']],
      ['apps/partner-platform/src/components/views/FrontDeskMobileWorkstationView.tsx', ['requires configured NHA'], ['91-4829-1029-3819', 'Ananya Sharma']],
      ['apps/partner-platform/src/components/views/ScanAndShareCounterView.tsx', ['91-XXXX-XXXX-XXXX'], ['IN0710002148', '91-8841-2904-8120']],
      ['apps/patient-app/src/components/Tata1mgQuickOrderModal.tsx', ['Partner Accreditation'], ['NABL ISO 15189']],
      ['apps/partner-platform/src/components/auth/HospitalStaffLogin.tsx', ['ISO 15189-Aligned'], ['Full NABL ISO 15189:2022 LIMS']],
      ['apps/partner-platform/src/components/common/UniversalAccountSettingsModal.tsx', ['External Verification Pending'], ['NABL ISO 15189 & ABDM 2.0 Level 3', 'ACCREDITED COMPREHENSIVE LABORATORY']],
      ['apps/company-platform/src/components/common/UniversalAccountSettingsModal.tsx', ['External Verification Pending'], ['NABL ISO 15189 & ABDM 2.0 Level 3']]
    ];
    for (const [rel, mustHave, mustNotHave] of wave4StaticChecks) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const s of mustHave) assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
      for (const bad of mustNotHave) assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }

    // 8e. Wave 5 checks: RazorpayEscrowService fail-closed, commercial mock key gone, HealthOS no fake allergies/vitals, zero empty catches in api-gateway
    const { RazorpayEscrowService } = await import('../../apps/api-gateway/dist/services/payment/RazorpayEscrowService.js');
    const prevRzWh = process.env['RAZORPAY_WEBHOOK_SECRET'];
    try {
      delete process.env['RAZORPAY_WEBHOOK_SECRET'];
      const esc = new RazorpayEscrowService();
      assert.equal(esc.verifyWebhookSignature('{"event":"payment.captured"}', 'any-sig'), false, 'RazorpayEscrowService MUST fail closed when secret missing');
    } finally {
      if (prevRzWh !== undefined) process.env['RAZORPAY_WEBHOOK_SECRET'] = prevRzWh; else delete process.env['RAZORPAY_WEBHOOK_SECRET'];
    }

    const wave5StaticChecks = [
      ['apps/api-gateway/src/services/payment/RazorpayEscrowService.ts', ['RAZORPAY_WEBHOOK_SECRET is not configured'], ['docsearch-escrow-secret-prod-2026']],
      ['apps/api-gateway/src/routes/company/commercial.routes.ts', ['GATEWAY_NOT_CONFIGURED'], ['rzp_test_docsearch_mock']],
      ['apps/api-gateway/src/services/security/MfaService.ts', ['mfa:last-step:', 'distributedCache'], []],
      ['apps/api-gateway/src/services/cache/DistributedCacheService.ts', ['redisClient.scan('], ['redisClient.keys(']],
      ['apps/company-platform/src/utils/partnerWelcomeKitPdf.ts', ['Support Desk:'], ['Dr. Anand Singhal', '98111 00223']],
      ['apps/partner-platform/src/components/health-os/DocSearchHealthOSContainer.tsx', ['useState<ActivePatientTab[]>([])'], ['91-8842-1094-3321', '91-4412-9981-1122', 'Acute Severe Sepsis']],
      ['apps/partner-platform/src/components/health-os/HealthOSCommandPalette.tsx', ['SEEDED_PATIENTS_REGISTRY: ActivePatientTab[] = []'], ['91-8842-1094-3321', '91-5521-8874-2201']],
      ['apps/company-platform/src/components/integration/FhirBundleValidatorModal.tsx', ['91-XXXX-XXXX-XXXX'], ['91-4829-1928-3920']],
      ['apps/company-platform/src/components/compliance/DpdpConsentErasureView.tsx', ['91-XXXX-XXXX-XXXX'], ['91-4433-2211-0099']],
      ['apps/company-platform/src/components/executive/AbdmNationalHealthStackConsoleView.tsx', ['91-XXXX-XXXX-XXXX'], ['91-4289-7102-5814']]
    ];
    for (const [rel, mustHave, mustNotHave] of wave5StaticChecks) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const s of mustHave) assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
      for (const bad of mustNotHave) assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }
    // 8f. Wave 6 checks: SSE CORS strict allowlist (no wildcard * or blind origin reflection), patient JWT iss/aud, zero fabricated blood groups/allergies
    const wave6StaticChecks = [
      ['apps/api-gateway/src/routes/realtime/config-stream.routes.ts', ['isAllowedCorsOrigin', 'crypto.randomBytes'], ["'Access-Control-Allow-Origin': '*'", 'Math.random()']],
      ['apps/api-gateway/src/routes/partner/hospital-events.routes.ts', ['allowedOrigins.includes(origin)', 'env.CORS_ORIGIN'], []],
      ['apps/api-gateway/src/routes/partner/telemedicine-signaling.routes.ts', ['allowedOrigins.includes(origin)', 'env.CORS_ORIGIN'], []],
      ['apps/api-gateway/src/repositories/partner/ProcurementRepository.ts', ['crypto.randomInt(100, 999)'], ['Math.random()']],
      ['apps/api-gateway/src/routes/patient/patient-mobile.routes.ts', ['expectedIssuer: env.JWT_ISSUER', 'expectedAudience: env.JWT_AUDIENCE'], ["|| 'B +ve'", "|| 'O+'", "['Penicillin (Mild)']"]],
      ['apps/partner-platform/src/components/ClinicalConsultationDomainManager.tsx', ["'Unknown'"], ['PENICILLIN ANAPHYLAXIS', 'B Positive (B+)']],
      ['apps/partner-platform/src/components/InpatientDomainManager.tsx', ["'Unknown'"], ['PENICILLIN ANAPHYLAXIS', 'O Positive (O+)']],
      ['apps/partner-platform/src/components/dialogs/PractoMigrationBridgeModal.tsx', ['data-preview-only="true"'], ['91-8844-2211-1021@abdm']],
      ['apps/patient-app/src/components/PatientLoginScreen.tsx', ["bloodGroup: 'Unknown'"], ["bloodGroup: 'B+'"]],
      ['apps/patient-app/src/components/DocSearchPlusSubscriptionModal.tsx', ["|| 'Unknown'"], ["|| 'B+'"]],
      ['apps/partner-platform/src/components/common/ThermalPrintPreviewModal.tsx', ["bloodGroup: 'Unknown'"], ["bloodGroup: 'O+'"]],
      ['apps/partner-platform/src/components/common/News2ClinicalAlertModal.tsx', ["bloodGroup: 'Unknown'"], ["bloodGroup: 'B+'"]],
      ['apps/partner-platform/src/components/common/GlobalCommandPalette.tsx', ["bloodGroup: 'Unknown'"], ["bloodGroup: 'B+'"]]
    ];
    for (const [rel, mustHave, mustNotHave] of wave6StaticChecks) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const s of mustHave) assert.ok(txt.includes(s), `${rel} must contain '${s}'`);
      for (const bad of mustNotHave) assert.ok(!txt.includes(bad), `${rel} must NOT contain '${bad}'`);
    }

    const admin = new pg.Client({
      connectionString: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres:password@127.0.0.1:5432/docsearch'
    });
    await admin.connect();
    try {
      const existingTenant = await admin.query('SELECT id FROM core.tenants LIMIT 1');
      const tid = existingTenant.rows[0]?.id;
      if (tid) {
        const disc = await threeWayPoMatchingService.recordDiscrepancy(tid, {
          poNumber: 'PO-VERIFY-1',
          grnNumber: 'GRN-VERIFY-1',
          invoiceNumber: 'INV-VERIFY-1',
          vendorName: 'Verify Vendor',
          vendorGstin: '27AAACC1209L1Z1',
          itemName: 'Test Item',
          sku: 'SKU-VERIFY-1',
          poQuantity: 10,
          poUnitPrice: 100,
          grnQuantity: 10,
          grnDate: '2027-01-01',
          billedQuantity: 10,
          billedUnitPrice: 110,
          exceptionType: 'PRICE_VARIANCE'
        });
        const list = await threeWayPoMatchingService.getDiscrepancies(tid);
        assert.ok(list.some((d) => d.discrepancyId === disc.discrepancyId));

        await antibiogramCdssService.upsertFacilityAntibiogram(tid, {
          facilityId: 'fac-verify-01',
          facilityName: 'Verify Hospital',
          periodYear: 2027,
          totalSpecimensTested: 5,
          pathogens: [],
          source: 'LAB_MICROBIOLOGY_ROLLUP'
        });
        const ab = await antibiogramCdssService.getFacilityAntibiogram(tid, 'fac-verify-01', 2027);
        assert.equal(ab?.totalSpecimensTested, 5);

        const sep = await sepsisDeteriorationSentinelService.evaluateAndPersist(tid, {
          patientId: 'pat-verify-01',
          uhid: 'UHID-V1',
          ageYears: 50,
          vitals: { systolicBp: 95, diastolicBp: 60, respiratoryRate: 24, pulseBpm: 110, oxygenSaturationPercent: 93, temperatureCelsius: 38.5 }
        });
        const radar = await sepsisDeteriorationSentinelService.getPatientDeteriorationRadar(tid, 'pat-verify-01');
        assert.equal(radar?.scoreValue, sep.scoreValue);

        await admin.query('DELETE FROM clinical.three_way_po_discrepancies WHERE discrepancy_id = $1', [disc.discrepancyId]);
        await admin.query('DELETE FROM clinical.facility_antibiograms WHERE facility_id = $1', ['fac-verify-01']);
        await admin.query('DELETE FROM clinical.sepsis_assessments WHERE id = $1', [sep.id]);
      }
    } finally {
      await admin.end();
    }
  } finally {
    await app.close();
  }
});
