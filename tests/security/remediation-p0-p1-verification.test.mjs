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

    // 9. Persistent services round-trip against PG 18 (cleaned up immediately)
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
