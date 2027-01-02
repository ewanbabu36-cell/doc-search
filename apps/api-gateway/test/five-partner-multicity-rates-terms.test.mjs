import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { buildApp } from '../dist/app.js';
import { signJwt } from '@docsearch/auth';
import {
  setupTestDatabase,
  TEST_SEEDS,
  operationalFacilities,
  investigationCatalog,
  medicationCatalog,
  billingServiceCatalog,
  eq,
  and
} from '@docsearch/database';
import {
  INDIAN_GST_STATE_CODES,
  computeGstBreakdown,
  assertDpcoCompliance
} from '../dist/services/partner/PriceResolutionEngine.js';
import { generatePathologyPdf } from '../dist/services/partner/PathologyPdfGenerator.js';

describe('Five Partner Types & Multi-City Unique Rate Cards / Versioned T&C Audit Suite', () => {
  let app;
  let testDb;

  const MASTER_SECRET = process.env['JWT_SECRET'] || 'docsearch_master_jwt_secret_dev_32char_key_only';
  const ISSUER = process.env['JWT_ISSUER'] || 'docsearch-api';
  const AUDIENCE = process.env['JWT_AUDIENCE'] || 'docsearch-platform';
  const TENANT_A = TEST_SEEDS.TENANT_A;
  const BRANCH_A = TEST_SEEDS.BRANCH_A;
  const BRANCH_MUMBAI = 'cccccccc-2222-4ccc-8ccc-cccccccc2701';

  function makeToken({ userId, email, tenantId = TENANT_A, branchId = BRANCH_A, roles, permissions }) {
    const claims = {
      sub: userId,
      email: email || `${String(roles[0]).toLowerCase()}@docsearch.health`,
      tenantId,
      ...(branchId ? { branchId } : {}),
      roles,
      permissions,
      iss: ISSUER,
      aud: AUDIENCE
    };
    return signJwt(claims, { secret: MASTER_SECRET, issuer: ISSUER, audience: AUDIENCE, expiresInSeconds: 3600 });
  }

  let adminToken;
  let radiologistToken;
  let cashOnlyClinicToken;
  let patnaPriceListId;
  let mumbaiPriceListId;
  let svcCbcId;
  let globalV1Id;
  let globalV1Hash;

  before(async () => {
    process.env['FREE_PLATFORM_MODE'] = 'true';
    process.env['JWT_SECRET'] = MASTER_SECRET;
    process.env['NODE_ENV'] = 'development';

    testDb = await setupTestDatabase();
    app = await buildApp({ db: testDb });
    await app.ready();

    adminToken = makeToken({
      userId: '99999999-9999-4999-8999-999999999999',
      email: 'admin.rates@docsearch.health',
      branchId: null,
      roles: ['HOSPITAL_ADMIN', 'HOSPITAL_DIRECTOR'],
      permissions: ['*']
    });

    radiologistToken = makeToken({
      userId: 'eeee5555-8492-4eee-8eee-849208492005',
      email: 'radiology@docsearch.health',
      roles: ['RADIOLOGIST'],
      permissions: [
        'radiology:read',
        'radiology:write',
        'clinical:radiology:read',
        'clinical:radiology:create',
        'clinical:radiology:update',
        'clinical:patients:read',
        'billing:invoices:read',
        'billing:invoices:create',
        'billing:invoices:update'
      ]
    });

    cashOnlyClinicToken = makeToken({
      userId: 'dddd4444-8492-4ddd-8ddd-849208492099',
      email: 'clinic.cash@docsearch.health',
      roles: ['CLINIC_ADMIN'],
      permissions: ['billing:invoices:read', 'billing:invoices:create', 'billing:invoices:update', 'partners:read', 'partners:create', 'partners:update']
    });

    // Provision second branch (Mumbai, MH stateCode 27) reusing TENANT_A's real operational partner/org FKs
    const db = testDb.db || testDb;
    const [existingFac] = await db
      .select({ partnerId: operationalFacilities.partnerId, organizationId: operationalFacilities.organizationId })
      .from(operationalFacilities)
      .where(eq(operationalFacilities.id, BRANCH_A))
      .limit(1);
    const realPartnerId = existingFac?.partnerId || TEST_SEEDS.PARTNER_A || TENANT_A;
    const realOrgId = existingFac?.organizationId || TEST_SEEDS.ORG_A || TENANT_A;

    await db.insert(operationalFacilities).values({
      id: BRANCH_MUMBAI,
      tenantId: TENANT_A,
      partnerId: realPartnerId,
      organizationId: realOrgId,
      facilityCode: 'BR-MUM-27',
      facilityName: 'Mumbai Flagship Diagnostic & Hospital',
      facilityType: 'INPATIENT_HOSPITAL',
      addressStreet: '101 Marine Drive',
      addressCity: 'Mumbai',
      addressState: 'Maharashtra',
      addressPostalCode: '400001',
      addressCountry: 'India',
      contactEmail: 'mumbai@docsearch.health',
      contactPhone: '+91-22-40001111',
      status: 'ACTIVE'
    }).onConflictDoNothing();
  });

  after(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
  });

  it('1. Complete 36 Indian GST state/UT codes & statutory GST Notification 04/2022 math', () => {
    assert.equal(Object.keys(INDIAN_GST_STATE_CODES).length, 36);
    assert.equal(INDIAN_GST_STATE_CODES['10'], 'Bihar');
    assert.equal(INDIAN_GST_STATE_CODES['27'], 'Maharashtra');
    assert.equal(INDIAN_GST_STATE_CODES['38'], 'Ladakh');

    // Non-ICU room <= ₹5,000/day = EXEMPT
    const roomLow = computeGstBreakdown({ domain: 'IPD_BED', amount: 4500, quantity: 1, perDayRoomRate: 4500, supplierStateCode: '27', buyerStateCode: '27' });
    assert.equal(roomLow.totalTaxAmount, 0);
    assert.equal(roomLow.ruleApplied, 'GST_NOTIF_04_2022_ROOM_UPTO_5000_EXEMPT');

    // Non-ICU room > ₹5,000/day intrastate (MH -> MH) = 2.5% CGST + 2.5% SGST
    const roomHighIntra = computeGstBreakdown({ domain: 'IPD_BED', amount: 6500, quantity: 1, perDayRoomRate: 6500, supplierStateCode: '27', buyerStateCode: '27' });
    assert.equal(roomHighIntra.totalTaxAmount, 325);
    assert.equal(roomHighIntra.cgstAmount, 162.5);
    assert.equal(roomHighIntra.sgstAmount, 162.5);
    assert.equal(roomHighIntra.igstAmount, 0);
    assert.equal(roomHighIntra.isInterstate, false);

    // Non-ICU room > ₹5,000/day interstate (MH -> BR) = 5% IGST
    const roomHighInter = computeGstBreakdown({ domain: 'IPD_BED', amount: 6500, quantity: 1, perDayRoomRate: 6500, supplierStateCode: '27', buyerStateCode: '10' });
    assert.equal(roomHighInter.igstAmount, 325);
    assert.equal(roomHighInter.cgstAmount, 0);
    assert.equal(roomHighInter.sgstAmount, 0);
    assert.equal(roomHighInter.isInterstate, true);

    // ICU room ₹12,000/day = 100% EXEMPT
    const icu = computeGstBreakdown({ domain: 'IPD_BED', amount: 12000, quantity: 1, perDayRoomRate: 12000, serviceName: 'SICU Ventilator Bed', supplierStateCode: '27', buyerStateCode: '27' });
    assert.equal(icu.totalTaxAmount, 0);
    assert.equal(icu.ruleApplied, 'GST_NOTIF_04_2022_ICU_EXEMPT');

    // Cosmetic = 18% GST
    const cosmetic = computeGstBreakdown({ domain: 'COSMETIC', amount: 10000, quantity: 1, isCosmetic: true, supplierStateCode: '27', buyerStateCode: '27' });
    assert.equal(cosmetic.totalTaxAmount, 1800);
    assert.equal(cosmetic.cgstAmount, 900);
    assert.equal(cosmetic.sgstAmount, 900);

    // DPCO ceiling check
    const dpcoOver = assertDpcoCompliance(150, 100, 12);
    assert.equal(dpcoOver.violated, true);
    const dpcoOk = assertDpcoCompliance(105, 100, 12);
    assert.equal(dpcoOk.violated, false);
  });

  it('2. Branch tax profile rejects mismatched GSTIN/stateCode and saves Patna vs Mumbai profiles', async () => {
    // Verify branch-locked Patna user is blocked (403) from mutating Mumbai branch
    const patnaOnlyToken = makeToken({
      userId: '99999999-9999-4999-8999-999999999888',
      email: 'patna.only@docsearch.health',
      branchId: BRANCH_A,
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*']
    });
    const crossBranchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/partner/facilities/${BRANCH_MUMBAI}/tax-profile`,
      headers: { Authorization: `Bearer ${patnaOnlyToken}` },
      payload: { cityTier: 'RURAL' }
    });
    assert.equal(crossBranchRes.statusCode, 403);

    const badRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/partner/facilities/${BRANCH_A}/tax-profile`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { gstin: '27ABCDE1234F1Z5', stateCode: '10' }
    });
    assert.equal(badRes.statusCode, 400);

    const patnaRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/partner/facilities/${BRANCH_A}/tax-profile`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        city: 'Patna',
        state: 'Bihar',
        stateCode: '10',
        cityTier: 'TIER_2',
        gstin: '10ABCDE1234F1Z5',
        nablAccredited: false
      }
    });
    assert.equal(patnaRes.statusCode, 200);

    const mumRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/partner/facilities/${BRANCH_MUMBAI}/tax-profile`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        city: 'Mumbai',
        state: 'Maharashtra',
        stateCode: '27',
        cityTier: 'METRO',
        gstin: '27ABCDE1234F1Z5',
        nablAccredited: true,
        nablCertNumber: 'MC-2027-REAL'
      }
    });
    assert.equal(mumRes.statusCode, 200);
  });

  it('3. Multi-city unique rate cards & item overrides resolve Patna ₹350 vs Mumbai ₹750 with fail-closed pending price', async () => {
    // Create service catalog item
    const svcRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/services',
      headers: { Authorization: `Bearer ${cashOnlyClinicToken}` },
      payload: {
        serviceCode: 'CBC-MULTI-01',
        serviceName: 'Complete Blood Count (CBC)',
        category: 'LAB_TEST',
        basePrice: 500,
        hsnSacCode: '999316'
      }
    });
    assert.equal(svcRes.statusCode, 201);
    svcCbcId = JSON.parse(svcRes.body).data.id;

    // Create Patna & Mumbai price lists
    const plPatna = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/price-lists',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: 'Patna Cash Tariff', branchId: BRANCH_A, cityCode: 'PAT', stateCode: '10', payerCategory: 'SELF_PAY', isDefault: true }
    });
    assert.equal(plPatna.statusCode, 201);
    patnaPriceListId = JSON.parse(plPatna.body).data.id;

    const plMum = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/price-lists',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { name: 'Mumbai Metro Tariff', branchId: BRANCH_MUMBAI, cityCode: 'BOM', stateCode: '27', payerCategory: 'SELF_PAY', isDefault: true }
    });
    assert.equal(plMum.statusCode, 201);
    mumbaiPriceListId = JSON.parse(plMum.body).data.id;

    // Save real item overrides into billing_price_list_items
    const ov1 = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${patnaPriceListId}/items`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { serviceCatalogId: svcCbcId, branchId: BRANCH_A, unitPrice: 350 }
    });
    assert.equal(ov1.statusCode, 201);

    const ov2 = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${mumbaiPriceListId}/items`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { serviceCatalogId: svcCbcId, branchId: BRANCH_MUMBAI, unitPrice: 750 }
    });
    assert.equal(ov2.statusCode, 201);

    // Resolve Patna quote
    const qPatna = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/rate-cards/resolve-quote',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { branchId: BRANCH_A, domain: 'LAB', serviceCode: 'CBC-MULTI-01', quantity: 1 }
    });
    assert.equal(qPatna.statusCode, 200);
    const patnaData = JSON.parse(qPatna.body).data;
    assert.equal(patnaData.unitPrice, 350);
    assert.equal(patnaData.priceResolved, true);

    // Resolve Mumbai quote
    const qMum = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/rate-cards/resolve-quote',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { branchId: BRANCH_MUMBAI, domain: 'LAB', serviceCode: 'CBC-MULTI-01', quantity: 1 }
    });
    assert.equal(qMum.statusCode, 200);
    const mumData = JSON.parse(qMum.body).data;
    assert.equal(mumData.unitPrice, 750);
    assert.equal(mumData.priceResolved, true);

    // Unknown service with no manual override MUST fail closed (pricePending: true, grandTotal: null)
    const qUnknown = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/rate-cards/resolve-quote',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { branchId: BRANCH_A, domain: 'PROCEDURE', serviceCode: 'NONEXISTENT-999', quantity: 1 }
    });
    assert.equal(qUnknown.statusCode, 200);
    const uData = JSON.parse(qUnknown.body).data;
    assert.equal(uData.pricePending, true);
    assert.equal(uData.grandTotal, null);
  });

  it('4. Versioned T&C engine enforces branch override precedence, immutable SHA-256 supersede & acceptance hash check', async () => {
    const v1 = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/terms-policies/publish',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        branchId: null,
        policyScope: 'GLOBAL',
        title: 'Tenant Global Policy',
        contentMarkdown: 'Standard refund up to 60 minutes prior to scheduled appointment.',
        rulesJson: { cancellationCutoffMinutes: 60, cancellationRefundPct: 100 }
      }
    });
    assert.equal(v1.statusCode, 201);
    const v1Body = JSON.parse(v1.body).data.version;
    globalV1Id = v1Body.id;
    globalV1Hash = v1Body.contentSha256;
    assert.equal(v1Body.versionNumber, 1);
    assert.equal(globalV1Hash.length, 64);

    // Publish Mumbai LAB override
    const mumLab = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/terms-policies/publish',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        branchId: BRANCH_MUMBAI,
        policyScope: 'LAB',
        title: 'Mumbai Lab Home Collection Policy',
        contentMarkdown: 'Home collection fee INR 200 waived above INR 1500 in Mumbai metro.',
        rulesJson: { labHomeCollectionFee: 200, labFreeHomeCollectionAbove: 1500 }
      }
    });
    assert.equal(mumLab.statusCode, 201);

    // Mumbai LAB resolves BRANCH_SCOPE_OVERRIDE; Patna LAB falls back to TENANT_GLOBAL_DEFAULT
    const effMum = JSON.parse((await app.inject({
      method: 'GET',
      url: `/api/v1/partner/terms-policies/effective?branchId=${BRANCH_MUMBAI}&policyScope=LAB`,
      headers: { Authorization: `Bearer ${adminToken}` }
    })).body).data;
    assert.equal(effMum.resolutionSource, 'BRANCH_SCOPE_OVERRIDE');

    const effPatna = JSON.parse((await app.inject({
      method: 'GET',
      url: `/api/v1/partner/terms-policies/effective?branchId=${BRANCH_A}&policyScope=LAB`,
      headers: { Authorization: `Bearer ${adminToken}` }
    })).body).data;
    assert.equal(effPatna.resolutionSource, 'TENANT_GLOBAL_DEFAULT');

    // Publish GLOBAL v2 -> supersedes v1
    const v2 = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/terms-policies/publish',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        branchId: null,
        policyScope: 'GLOBAL',
        title: 'Tenant Global Policy',
        contentMarkdown: 'Updated policy: refund cutoff is now 120 minutes prior to visit.',
        rulesJson: { cancellationCutoffMinutes: 120, cancellationRefundPct: 90 }
      }
    });
    assert.equal(v2.statusCode, 201);
    const v2Body = JSON.parse(v2.body).data.version;
    assert.equal(v2Body.versionNumber, 2);
    assert.notEqual(v2Body.contentSha256, globalV1Hash);

    // Acceptance rejects mismatched SHA-256 with 409, accepts valid SHA-256 with 201
    const badAcc = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/terms-policies/accept',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        referenceType: 'BOOKING',
        referenceId: 'BK-TEST-001',
        termsVersionId: globalV1Id,
        contentSha256: '0'.repeat(64)
      }
    });
    assert.equal(badAcc.statusCode, 409);

    const okAcc = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/terms-policies/accept',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        referenceType: 'BOOKING',
        referenceId: 'BK-TEST-001',
        termsVersionId: v2Body.id,
        contentSha256: v2Body.contentSha256
      }
    });
    assert.equal(okAcc.statusCode, 201);
  });

  it('5. Public booking & rates endpoints fail closed 404 on unknown partner slug (zero cross-tenant leak)', async () => {
    const r1 = await app.inject({ method: 'GET', url: '/api/v1/public/partners/unknown-slug-99999/rates-and-terms' });
    assert.equal(r1.statusCode, 404);

    const r2 = await app.inject({ method: 'GET', url: '/api/v1/public/booking/unknown-slug-99999/meta' });
    assert.equal(r2.statusCode, 404);
  });

  it('6. All 5 partner P0 fixes: Hospital free-mode quota, Clinic DB fees & auth templates, Pathology PDF honesty, Radiology RBAC', async () => {
    // HOSPITAL: FREE_PLATFORM_MODE=true disables 10-bed ceiling
    const bedQuota = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/inpatient/quota/check-bed',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: { activeBedsCount: 120, planTier: 'COMMUNITY' }
    });
    assert.equal(bedQuota.statusCode, 200);
    assert.equal(JSON.parse(bedQuota.body).data.status, 'WITHIN_QUOTA');

    // CLINIC: /roster/fees persists to PostgreSQL consultation_fee_matrices
    const feePost = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/roster/fees',
      headers: { Authorization: `Bearer ${cashOnlyClinicToken}` },
      payload: { specialtyCode: 'CARDIOLOGY', consultationType: 'IN_PERSON_OPD', baseFeeAmount: 900, followUpFeeAmount: 450, followUpValidityDays: 7 }
    });
    assert.equal(feePost.statusCode, 201);
    const feeId = JSON.parse(feePost.body).data.id;

    const feePut = await app.inject({
      method: 'PUT',
      url: `/api/v1/partner/roster/fees/${feeId}`,
      headers: { Authorization: `Bearer ${cashOnlyClinicToken}` },
      payload: { baseFeeAmount: 950 }
    });
    assert.equal(feePut.statusCode, 200);
    assert.equal(Number(JSON.parse(feePut.body).data.baseFeeAmount), 950);

    // CLINIC: /prescription-templates requires authentication (no unauth cross-tenant leak)
    const tmplUnauth = await app.inject({ method: 'GET', url: '/api/v1/partner/clinical/prescription-templates' });
    assert.equal(tmplUnauth.statusCode, 401);

    // PATHOLOGY: PDF generator does NOT emit fake NABL cert MC-4892-2026 and defaults to unverified
    const pdfBuf = generatePathologyPdf({
      orderNumber: 'LAB-1001',
      reportNumber: 'REP-1001',
      patientName: 'Test Patient',
      patientMrn: 'MRN-1001',
      patientAge: 34,
      patientGender: 'Male',
      orderingDoctor: 'Dr. Test',
      accessionNumber: 'ACC-1',
      specimenType: 'SERUM',
      facilityName: 'Patna Honest Lab',
      organizationName: 'Patna Diagnostics',
      orderedAt: new Date().toISOString(),
      finalizedAt: null,
      reportStatus: 'PRELIMINARY',
      investigationName: 'CBC',
      category: 'HEMATOLOGY',
      impression: 'Pending verification',
      verifyingPathologist: 'Pending',
      results: [{ parameterName: 'Hb', resultValue: '13.2', unit: 'g/dL', referenceRange: '13-17', abnormalFlag: 'NORMAL' }]
    });
    const pdfStr = pdfBuf.toString('latin1');
    assert.equal(pdfStr.includes('MC-4892-2026'), false);
    assert.equal(pdfStr.includes('FINAL NABL APPROVED'), false);
    assert.equal(pdfStr.includes('PRELIMINARY'), true);

    // DIAGNOSTIC_CENTRE: Radiology finalize route no longer blocks RADIOLOGIST with RBAC role error
    const radFinalize = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/radiology/reports/00000000-0000-4000-8000-000000000001/finalize',
      headers: { Authorization: `Bearer ${radiologistToken}` },
      payload: { impression: 'Normal' }
    });
    const radBody = radFinalize.body || '';
    // Expect anti-enumeration scope error for nonexistent report UUID, NOT RBAC role rejection!
    assert.equal(radBody.includes('RBAC access denied'), false);
    assert.equal(radBody.includes('Target radiology report does not exist'), true);
  });

  it('7. Rate-card cloning (parent inheritance + multiplier), maker-checker approval, and bulk CSV import', async () => {
    // Clone Mumbai rate card (CBC = ₹750) to Delhi (07) with -20% multiplier -> ₹600
    const cloneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${mumbaiPriceListId}/clone`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        name: 'Delhi Branch Tariff',
        cityCode: 'DEL',
        stateCode: '07',
        multiplierPct: -20
      }
    });
    assert.equal(cloneRes.statusCode, 201);
    const cloned = JSON.parse(cloneRes.body).data;
    assert.equal(cloned.clonedItemsCount, 1);
    assert.equal(cloned.priceList.status, 'DRAFT');
    assert.equal(cloned.priceList.parentPriceListId, mumbaiPriceListId);
    const delhiId = cloned.priceList.id;

    // Verify cloned item price is exactly ₹600.00
    const itemsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${delhiId}/items`,
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(itemsRes.statusCode, 200);
    const items = JSON.parse(itemsRes.body).data;
    assert.equal(Number(items[0].unitPrice), 600);

    // Bulk CSV import: 1 valid update (CBC-MULTI-01 -> 580), 1 unmatched code, 1 invalid negative price
    const csvRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${delhiId}/import-csv`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        csvText: [
          'serviceCode,unitPrice,emergencySurchargePct,nightSurchargePct',
          'CBC-MULTI-01,580,15,10',
          'UNKNOWN-SKU-404,250,0,0',
          'CBC-MULTI-01,-50,0,0'
        ].join('\n')
      }
    });
    assert.equal(csvRes.statusCode, 200);
    const csvSummary = JSON.parse(csvRes.body).data;
    assert.equal(csvSummary.updated, 1);
    assert.deepEqual(csvSummary.unmatched, ['UNKNOWN-SKU-404']);
    assert.equal(csvSummary.errors.length, 1);

    // Maker-checker approval activates DRAFT -> ACTIVE and increments version
    const appRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/rate-cards/price-lists/${delhiId}/approve`,
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(appRes.statusCode, 200);
    const approved = JSON.parse(appRes.body).data;
    assert.equal(approved.status, 'ACTIVE');
    assert.ok(approved.approvedBy);
    assert.ok(approved.approvedAt);
    assert.equal(approved.version, 2);
  });

  it('8. Clinic roster slots fail closed (404 on unknown slot) and zero formulary[0] silent swap remains', async () => {
    const slotRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/partner/roster/slots/00000000-0000-4000-8000-000000000099/block',
      headers: { Authorization: `Bearer ${cashOnlyClinicToken}` },
      payload: { blockReason: 'Doctor unavailable' }
    });
    assert.equal(slotRes.statusCode, 404);

    // Verify FastPharmacyPosCounterView.tsx contains zero INDIAN_PHARMACY_FORMULARY[0] fallback swaps
    const posSrc = fs.readFileSync(
      new URL('../../partner-platform/src/components/views/FastPharmacyPosCounterView.tsx', import.meta.url),
      'utf8'
    );
    assert.equal(posSrc.includes('INDIAN_PHARMACY_FORMULARY[0]'), false);

    // Verify PathologyHomeActivityHub.tsx no longer initializes/falls back to INITIAL_3PHASE_LIMS_ORDERS
    const pathSrc = fs.readFileSync(
      new URL('../../partner-platform/src/components/PathologyHomeActivityHub.tsx', import.meta.url),
      'utf8'
    );
    assert.equal(pathSrc.includes('setOrders(INITIAL_3PHASE_LIMS_ORDERS'), false);
    assert.equal(pathSrc.includes('useState<InvestigationOrderDto[]>(() => INITIAL_3PHASE_LIMS_ORDERS'), false);

    // Verify public-booking.routes.ts contains zero cross-tenant operationalPartners/Facilities/Departments LIMIT 1 fallbacks
    const pubSrc = fs.readFileSync(
      new URL('../src/routes/public/public-booking.routes.ts', import.meta.url),
      'utf8'
    );
    assert.equal(pubSrc.includes('anyPartner ='), false);
    assert.equal(pubSrc.includes('anyFac ='), false);
    assert.equal(pubSrc.includes('anyDept ='), false);
  });
});
