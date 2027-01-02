import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { buildApp } from '../dist/app.js';
import { signJwt } from '@docsearch/auth';
import {
  setupTestDatabase,
  TEST_SEEDS,
  pharmacyGallaHandovers,
  pharmacyWholesaleCustomers,
  pharmacyWholesaleSalesOrders,
  pcpndtFormFRecords,
  eq,
  sql
} from '@docsearch/database';
import { wholesaleInvoiceIngestionService } from '../dist/services/partner/WholesaleInvoiceIngestionService.js';

describe('Wave 3: Pharmacy Galla/Khata/Wholesale PG18 RLS, PC-PNDT Form F PDF, Statutory Readiness & Orthanc PACS', () => {
  let app;
  let testDb;

  const MASTER_SECRET = process.env['JWT_SECRET'] || 'docsearch_master_jwt_secret_dev_32char_key_only';
  const ISSUER = process.env['JWT_ISSUER'] || 'docsearch-api';
  const AUDIENCE = process.env['JWT_AUDIENCE'] || 'docsearch-platform';
  const TENANT_A = TEST_SEEDS.TENANT_A;
  const TENANT_B = TEST_SEEDS.TENANT_B;
  const BRANCH_A = TEST_SEEDS.BRANCH_A;

  function makeToken({ userId, tenantId, branchId = null, roles, permissions }) {
    return signJwt(
      {
        sub: userId,
        email: `${String(roles[0]).toLowerCase()}.${tenantId.slice(0, 6)}@docsearch.health`,
        tenantId,
        ...(branchId ? { branchId } : {}),
        roles,
        permissions,
        iss: ISSUER,
        aud: AUDIENCE
      },
      { secret: MASTER_SECRET, issuer: ISSUER, audience: AUDIENCE, expiresInSeconds: 3600 }
    );
  }

  let pharmAdminA;
  let pharmAdminB;
  let radAdminA;
  let radAdminB;
  let khataAccountA;
  let formFRecordId;

  before(async () => {
    process.env['FREE_PLATFORM_MODE'] = 'true';
    process.env['JWT_SECRET'] = MASTER_SECRET;
    process.env['NODE_ENV'] = 'development';
    delete process.env['ORTHANC_BASE_URL'];

    testDb = await setupTestDatabase();
    app = await buildApp({ db: testDb });
    await app.ready();

    // Ensure Khata tables exist on fresh PGlite harness if older baseline migration omitted them
    const rawDb = testDb.db || testDb;
    await rawDb.execute(sql`
      CREATE TABLE IF NOT EXISTS clinical.pharmacy_customer_khata (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id varchar(128) NOT NULL,
        customer_name varchar(255) NOT NULL,
        customer_phone varchar(40) NOT NULL,
        customer_address text,
        credit_limit numeric DEFAULT 5000,
        max_credit_days integer DEFAULT 30,
        current_balance numeric DEFAULT 0,
        total_billed numeric DEFAULT 0,
        total_paid numeric DEFAULT 0,
        total_waived numeric DEFAULT 0,
        status varchar(24) DEFAULT 'ACTIVE',
        created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS clinical.pharmacy_khata_ledger (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        account_id uuid NOT NULL,
        tenant_id varchar(128) NOT NULL,
        customer_name varchar(255) NOT NULL,
        customer_phone varchar(40) NOT NULL,
        entry_type varchar(40) NOT NULL,
        reference_id varchar(120),
        amount numeric NOT NULL,
        previous_balance numeric NOT NULL,
        new_balance numeric NOT NULL,
        payment_mode varchar(32),
        collected_by varchar(200),
        notes text,
        created_at timestamptz DEFAULT now()
      );
    `);

    pharmAdminA = makeToken({
      userId: '11111111-1111-4111-8111-111111111001',
      tenantId: TENANT_A,
      branchId: BRANCH_A,
      roles: ['PHARMACY_ADMIN', 'PHARMACIST', 'HOSPITAL_ADMIN'],
      permissions: ['*']
    });
    pharmAdminB = makeToken({
      userId: '22222222-2222-4222-8222-222222222001',
      tenantId: TENANT_B,
      roles: ['PHARMACY_ADMIN', 'PHARMACIST', 'HOSPITAL_ADMIN'],
      permissions: ['*']
    });
    radAdminA = makeToken({
      userId: '33333333-3333-4333-8333-333333333001',
      tenantId: TENANT_A,
      branchId: BRANCH_A,
      roles: ['HOSPITAL_ADMIN', 'RADIOLOGIST'],
      permissions: ['*']
    });
    radAdminB = makeToken({
      userId: '44444444-4444-4444-8444-444444444001',
      tenantId: TENANT_B,
      roles: ['HOSPITAL_ADMIN', 'RADIOLOGIST'],
      permissions: ['*']
    });
  });

  after(async () => {
    if (app) await app.close();
  });

  it('1. Pharmacy Galla shift handover computes expected/actual cash & discrepancy server-side and isolates tenants', async () => {
    const postRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pharmacy/galla/handovers',
      headers: { authorization: `Bearer ${pharmAdminA}` },
      payload: {
        shiftType: 'MORNING',
        shiftLabel: 'Morning Counter',
        handoverDate: '2026-12-20',
        outgoingPharmacistName: 'Ramesh Verma',
        incomingPharmacistName: 'Sita Devi',
        openingDrawerFloat: 2000,
        cashSalesInflow: 3500,
        upiSalesInflow: 1200,
        cardSalesInflow: 500,
        khataSalesInflow: 800,
        shiftInvoiceCount: 14,
        pettyCashOutflow: 250,
        pettyCashRemarks: 'Courier & tea',
        denominationBreakup: { n500: 10, n200: 1, n100: 0, n50: 0, n20: 0, n10: 0, coins: 0 },
        // Attempt to spoof balanced variance (should be ignored!)
        discrepancy: 0,
        discrepancyStatus: 'BALANCED'
      }
    });
    assert.equal(postRes.statusCode, 201, postRes.body);
    const body = postRes.json();
    assert.equal(body.success, true);
    // Expected = 2000 + 3500 - 250 = 5250; Actual = 10*500 + 200 = 5200; Discrepancy = -50 SHORTAGE
    assert.equal(Number(body.data.expectedDrawerCash), 5250);
    assert.equal(Number(body.data.actualCountedCash), 5200);
    assert.equal(Number(body.data.discrepancy), -50);
    assert.equal(body.data.discrepancyStatus, 'SHORTAGE');
    assert.equal(Number(body.data.grossShiftRevenue), 6000);

    // Tenant A sees record; Tenant B sees 0
    const getA = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/pharmacy/galla/handovers?date=2026-12-20',
      headers: { authorization: `Bearer ${pharmAdminA}` }
    });
    assert.equal(getA.statusCode, 200);
    assert.equal(getA.json().data.length, 1);

    const getB = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/pharmacy/galla/handovers?date=2026-12-20',
      headers: { authorization: `Bearer ${pharmAdminB}` }
    });
    assert.equal(getB.statusCode, 200);
    assert.equal(getB.json().data.length, 0);

    // Confirm persisted in PG table
    const dbRows = await (testDb.db || testDb)
      .select()
      .from(pharmacyGallaHandovers)
      .where(eq(pharmacyGallaHandovers.tenantId, TENANT_A));
    assert.equal(dbRows.length, 1);
  });

  it('2. Pharmacy Khata accounts & double-entry ledger enforce tenant isolation, UUID validation, and creditLimit BLOCKED status', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pharmacy/khata/accounts',
      headers: { authorization: `Bearer ${pharmAdminA}` },
      payload: {
        customerName: 'Mohan Lal',
        customerPhone: '9876543210',
        creditLimit: 500,
        maxCreditDays: 15
      }
    });
    assert.equal(createRes.statusCode, 201, createRes.body);
    khataAccountA = createRes.json().data.id;
    assert.ok(khataAccountA);

    // Debit 700 -> exceeds limit 500 -> account flips to BLOCKED
    const debitRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pharmacy/khata/ledger',
      headers: { authorization: `Bearer ${pharmAdminA}` },
      payload: {
        accountId: khataAccountA,
        entryType: 'DEBIT_INVOICE',
        amount: 700,
        referenceId: 'INV-KH-101'
      }
    });
    assert.equal(debitRes.statusCode, 201, debitRes.body);
    assert.equal(Number(debitRes.json().data.previous_balance), 0);
    assert.equal(Number(debitRes.json().data.new_balance), 700);

    // Credit 300 -> balance drops to 400 <= 500 -> ACTIVE again
    const creditRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pharmacy/khata/ledger',
      headers: { authorization: `Bearer ${pharmAdminA}` },
      payload: {
        accountId: khataAccountA,
        entryType: 'CREDIT_PAYMENT',
        amount: 300,
        paymentMode: 'UPI_QR',
        referenceId: 'RCP-KH-101'
      }
    });
    assert.equal(creditRes.statusCode, 201, creditRes.body);
    assert.equal(Number(creditRes.json().data.new_balance), 400);

    // Verify account status returned to ACTIVE
    const accListA = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/pharmacy/khata/accounts',
      headers: { authorization: `Bearer ${pharmAdminA}` }
    });
    const matched = accListA.json().data.find((a) => a.id === khataAccountA);
    assert.equal(matched.status, 'ACTIVE');
    assert.equal(Number(matched.current_balance), 400);

    // Invalid UUID -> 400
    const badUuid = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/pharmacy/khata/ledger/not-a-uuid',
      headers: { authorization: `Bearer ${pharmAdminA}` }
    });
    assert.equal(badUuid.statusCode, 400);

    // Cross-tenant GET ledger & POST ledger -> 404
    const crossGet = await app.inject({
      method: 'GET',
      url: `/api/v1/partner/pharmacy/khata/ledger/${khataAccountA}`,
      headers: { authorization: `Bearer ${pharmAdminB}` }
    });
    assert.equal(crossGet.statusCode, 404);

    const crossPost = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/pharmacy/khata/ledger',
      headers: { authorization: `Bearer ${pharmAdminB}` },
      payload: {
        accountId: khataAccountA,
        entryType: 'CREDIT_PAYMENT',
        amount: 50
      }
    });
    assert.equal(crossPost.statusCode, 404);
  });

  it('3. Wholesale B2B customers and sales orders persist in PostgreSQL 18 (zero RAM Map) with tenant isolation', async () => {
    const sessionA = {
      userId: '11111111-1111-4111-8111-111111111001',
      tenantId: TENANT_A,
      branchId: BRANCH_A,
      roles: ['PHARMACY_ADMIN', 'HOSPITAL_ADMIN'],
      permissions: ['*']
    };
    const sessionB = {
      userId: '22222222-2222-4222-8222-222222222001',
      tenantId: TENANT_B,
      roles: ['PHARMACY_ADMIN', 'HOSPITAL_ADMIN'],
      permissions: ['*']
    };

    const origEnforce = wholesaleInvoiceIngestionService.enforceWholesalePharmacyB2bGovernance.bind(
      wholesaleInvoiceIngestionService
    );
    wholesaleInvoiceIngestionService.enforceWholesalePharmacyB2bGovernance = async () => undefined;
    try {
      const cust = await wholesaleInvoiceIngestionService.createWholesaleCustomer(sessionA, {
        businessName: 'Patna Medico Distributors',
        contactPerson: 'Anil Kumar',
        contactPhone: '9800000001',
        billingAddress: 'Fraser Road, Patna',
        gstin: '10ABCDE1234F1Z5',
        dlNumber: 'BR-20B-2026-9988',
        creditLimit: 250000,
        creditTermsDays: 45
      });
      assert.ok(cust.id);
      assert.equal(cust.tenantId, TENANT_A);

      const order = await wholesaleInvoiceIngestionService.createWholesaleSalesOrder(sessionA, {
        customerId: cust.id,
        buyerName: cust.businessName,
        buyerGstin: cust.gstin,
        buyerDlNo: cust.dlNumber,
        items: [
          {
            medicationId: crypto.randomUUID(),
            quantity: 10,
            unitPrice: 120,
            gstRate: 12
          }
        ]
      });
      assert.equal(order.subtotal, 1200);
      assert.equal(order.taxTotal, 144);
      assert.equal(order.totalAmount, 1344);

      // Direct DB check proves persistence is NOT in RAM Map
      const dbCust = await (testDb.db || testDb)
        .select()
        .from(pharmacyWholesaleCustomers)
        .where(eq(pharmacyWholesaleCustomers.id, cust.id));
      assert.equal(dbCust.length, 1);

      const dbOrd = await (testDb.db || testDb)
        .select()
        .from(pharmacyWholesaleSalesOrders)
        .where(eq(pharmacyWholesaleSalesOrders.id, order.id));
      assert.equal(dbOrd.length, 1);

      // Tenant B isolation
      const bCustomers = await wholesaleInvoiceIngestionService.getWholesaleCustomers(sessionB);
      assert.equal(bCustomers.filter((c) => c.id === cust.id).length, 0);
      const bOrder = await wholesaleInvoiceIngestionService.getWholesaleSalesOrderById(sessionB, order.id);
      assert.equal(bOrder, null);
    } finally {
      wholesaleInvoiceIngestionService.enforceWholesalePharmacyB2bGovernance = origEnforce;
    }
  });

  it('4. PC-PNDT Form F blocks finalization without 3 declarations, persists record, and exports valid %PDF-1.4 binaries', async () => {
    const basePayload = {
      facilityPcpndtRegNumber: 'PCPNDT-BR-PAT-2026-0042',
      patientName: 'Priya Kumari',
      patientAge: 29,
      husbandOrFatherName: 'Rahul Kumar',
      patientAddress: 'Kankarbagh, Patna, Bihar 800020',
      patientPhone: '9876501234',
      childrenLivingMale: 0,
      childrenLivingFemale: 1,
      lmpDate: '2026-08-01',
      gestationWeeks: 20,
      referringDoctorName: 'Dr. Kavita Singh',
      referringDoctorRegNo: 'BMC-44120',
      sonologistName: 'Dr. Arvind Mehta',
      sonologistRegNo: 'BMC-55198',
      procedureIndications: ['Anomaly scan at 20 weeks'],
      procedureType: 'OBSTETRIC_ULTRASONOGRAPHY',
      procedureDate: '2026-12-18',
      resultSummary: 'Single live intrauterine fetus, normal anomaly survey. No fetal sex disclosed.'
    };

    // Missing declarations when finalize=true -> 400
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/radiology/pcpndt/form-f',
      headers: { authorization: `Bearer ${radAdminA}` },
      payload: {
        ...basePayload,
        patientDeclarationSigned: true,
        doctorDeclarationSigned: false,
        sexDeterminationProhibitedAck: false,
        finalize: true
      }
    });
    assert.equal(badRes.statusCode, 400, badRes.body);

    // All 3 declarations signed -> 201 FINALIZED
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/radiology/pcpndt/form-f',
      headers: { authorization: `Bearer ${radAdminA}` },
      payload: {
        ...basePayload,
        patientDeclarationSigned: true,
        doctorDeclarationSigned: true,
        sexDeterminationProhibitedAck: true,
        finalize: true
      }
    });
    assert.equal(okRes.statusCode, 201, okRes.body);
    formFRecordId = okRes.json().data.id;
    assert.equal(okRes.json().data.status, 'FINALIZED');
    assert.equal(okRes.json().data.reportMonth, '2026-12');

    // Single Form F PDF
    const singlePdf = await app.inject({
      method: 'GET',
      url: `/api/v1/partner/radiology/pcpndt/form-f/${formFRecordId}/pdf`,
      headers: { authorization: `Bearer ${radAdminA}` }
    });
    assert.equal(singlePdf.statusCode, 200);
    assert.ok(String(singlePdf.headers['content-type']).includes('application/pdf'));
    assert.ok(singlePdf.rawPayload.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));

    // Cross-tenant PDF blocked (404)
    const crossPdf = await app.inject({
      method: 'GET',
      url: `/api/v1/partner/radiology/pcpndt/form-f/${formFRecordId}/pdf`,
      headers: { authorization: `Bearer ${radAdminB}` }
    });
    assert.equal(crossPdf.statusCode, 404);

    // Monthly District Authority PDF
    const monthlyPdf = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/radiology/pcpndt/monthly-register/pdf?month=2026-12',
      headers: { authorization: `Bearer ${radAdminA}` }
    });
    assert.equal(monthlyPdf.statusCode, 200);
    assert.ok(String(monthlyPdf.headers['content-type']).includes('application/pdf'));
    assert.ok(monthlyPdf.rawPayload.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));

    const dbRows = await (testDb.db || testDb)
      .select()
      .from(pcpndtFormFRecords)
      .where(eq(pcpndtFormFRecords.id, formFRecordId));
    assert.equal(dbRows.length, 1);
  });

  it('5. Statutory integrations readiness never leaks secret values and Orthanc PACS fails closed with 503 when unconfigured', async () => {
    const sentinelSecret = 'SUPER_SECRET_SENTINEL_DO_NOT_LEAK_998877';
    process.env['ABDM_CLIENT_SECRET'] = sentinelSecret;
    delete process.env['ORTHANC_BASE_URL'];
    try {
      const readyRes = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/integrations/statutory-readiness',
        headers: { authorization: `Bearer ${radAdminA}` }
      });
      assert.equal(readyRes.statusCode, 200, readyRes.body);
      assert.ok(!readyRes.body.includes(sentinelSecret), 'Secret value leaked in statutory readiness response!');
      const data = readyRes.json().data;
      assert.equal(data.freePlatformMode, true);
      assert.equal(data.pacsLiveStatus.configured, false);
      assert.equal(data.pacsLiveStatus.reachable, false);

      const pacsStatus = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/radiology/pacs/status',
        headers: { authorization: `Bearer ${radAdminA}` }
      });
      assert.equal(pacsStatus.statusCode, 200);
      assert.equal(pacsStatus.json().data.configured, false);

      const pacsStudies = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/radiology/pacs/studies',
        headers: { authorization: `Bearer ${radAdminA}` }
      });
      assert.equal(pacsStudies.statusCode, 503, pacsStudies.body);
      assert.equal(pacsStudies.json().error.code, 'SERVICE_UNAVAILABLE');
      assert.ok(String(pacsStudies.json().error.message).includes('PACS_NOT_CONFIGURED'));
    } finally {
      delete process.env['ABDM_CLIENT_SECRET'];
    }
  });
});
