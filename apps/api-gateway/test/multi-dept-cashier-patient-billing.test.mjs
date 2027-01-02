import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../dist/app.js';
import { signJwt } from '@docsearch/auth';
import { setupTestDatabase, TEST_SEEDS } from '@docsearch/database';

describe('Multi-Department Charge Entry -> Admin Guardian Dues Desk -> Cashier-Only Collection -> Patient App Live Ledger', () => {
  let app;
  let testDb;

  const MASTER_SECRET = process.env['JWT_SECRET'] || 'docsearch_master_jwt_secret_dev_32char_key_only';
  const ISSUER = process.env['JWT_ISSUER'] || 'docsearch-api';
  const AUDIENCE = process.env['JWT_AUDIENCE'] || 'docsearch-platform';
  const TENANT_A = TEST_SEEDS.TENANT_A;
  const BRANCH_A = TEST_SEEDS.BRANCH_A;

  function makeToken({ userId, email, roles, permissions, phone }) {
    const claims = {
      sub: userId,
      email: email || `${String(roles[0]).toLowerCase()}@docsearch.health`,
      tenantId: TENANT_A,
      branchId: BRANCH_A,
      roles,
      permissions,
      ...(phone ? { phone } : {}),
      iss: ISSUER,
      aud: AUDIENCE
    };
    return signJwt(claims, { secret: MASTER_SECRET, issuer: ISSUER, audience: AUDIENCE, expiresInSeconds: 3600 });
  }

  let patientId;
  let otherPatientId;
  let encounterId;
  let invoiceId;
  const patientPhone = '9876500991';
  const otherPhone = '9876500992';

  before(async () => {
    testDb = await setupTestDatabase();
    process.env['JWT_SECRET'] = MASTER_SECRET;
    process.env['NODE_ENV'] = 'development';
    app = await buildApp({ db: testDb });
    await app.ready();
  });

  after(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
  });

  it('1. Setup patient, encounter & separate patient for IDOR check', async () => {
    const adminToken = makeToken({
      userId: '99999999-9999-4999-8999-999999999999',
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*']
    });

    const p1 = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/patients',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Arjun',
        lastName: 'Verma',
        gender: 'MALE',
        dateOfBirth: '1980-03-10',
        mobileNumber: `+91-${patientPhone}`
      }
    });
    assert.strictEqual(p1.statusCode, 201);
    patientId = JSON.parse(p1.body).data.id;

    const p2 = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/patients',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Meera',
        lastName: 'Nair',
        gender: 'FEMALE',
        dateOfBirth: '1992-07-22',
        mobileNumber: `+91-${otherPhone}`
      }
    });
    assert.strictEqual(p2.statusCode, 201);
    otherPatientId = JSON.parse(p2.body).data.id;

    const enc = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/encounters',
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        patientId,
        doctorId: '99999999-9999-4999-8999-999999999999',
        encounterType: 'IPD',
        status: 'ADMITTED',
        department: 'ICU',
        reason: 'Critical care observation'
      }
    });
    assert.strictEqual(enc.statusCode, 201);
    encounterId = JSON.parse(enc.body).data.id;
  });

  it('2. Departments (ICU, OT, Blood Bank) post CAPTURED charges awaiting central Cashier', async () => {
    const icuNurseToken = makeToken({
      userId: TEST_SEEDS.STAFF_ID_A,
      roles: ['STAFF_NURSE'],
      permissions: ['clinical:encounters:create', 'clinical:patients:read', 'inpatient:read']
    });
    const doctorToken = makeToken({
      userId: TEST_SEEDS.DOCTOR_ID,
      roles: ['DOCTOR'],
      permissions: ['clinical:encounters:create', 'clinical:patients:read']
    });
    const labAdminToken = makeToken({
      userId: '99999999-9999-4999-8999-999999999999',
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*']
    });

    const icuRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/smart-icu/charges',
      headers: { Authorization: `Bearer ${icuNurseToken}` },
      payload: {
        patientId,
        encounterId,
        items: [{ description: 'ICU Ventilator Support (Day 1)', quantity: 1, unitPrice: 8500 }]
      }
    });
    assert.strictEqual(icuRes.statusCode, 201, icuRes.body);
    const icuBody = JSON.parse(icuRes.body);
    assert.strictEqual(icuBody.data.charge.sourceDomain, 'ICU');
    assert.strictEqual(icuBody.data.charge.status, 'CAPTURED');

    const otRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/ot/schedules/sch-test-001/charges',
      headers: { Authorization: `Bearer ${doctorToken}` },
      payload: {
        patientId,
        encounterId,
        items: [{ description: 'OT Theatre & Anaesthesia Charges', quantity: 1, unitPrice: 15000 }]
      }
    });
    assert.strictEqual(otRes.statusCode, 201, otRes.body);

    const bbRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/blood-bank/charges',
      headers: { Authorization: `Bearer ${labAdminToken}` },
      payload: {
        patientId,
        encounterId,
        items: [{ description: 'PRBC Crossmatched Blood Unit', quantity: 1, unitPrice: 2500 }]
      }
    });
    assert.strictEqual(bbRes.statusCode, 201, bbRes.body);

    // Ensure CAPTURED charges now appear in unbilled-charges (fixing the old status mismatch bug!)
    const unbilledRes = await app.inject({
      method: 'GET',
      url: `/api/v1/partner/billing/unbilled-charges?patientId=${patientId}`,
      headers: { Authorization: `Bearer ${labAdminToken}` }
    });
    assert.strictEqual(unbilledRes.statusCode, 200);
    const unbilledBody = JSON.parse(unbilledRes.body);
    const depts = new Set(unbilledBody.data.unbilledCharges.map((u) => u.department));
    assert.ok(depts.has('ICU'), 'ICU CAPTURED charge must appear in unbilled-charges');
    assert.ok(depts.has('OT'), 'OT CAPTURED charge must appear in unbilled-charges');
    assert.ok(depts.has('BLOOD_BANK'), 'BLOOD_BANK CAPTURED charge must appear in unbilled-charges');
  });

  it('3. Admin sees consolidated dues across departments and logs guardian call immutably', async () => {
    const adminToken = makeToken({
      userId: '99999999-9999-4999-8999-999999999999',
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*']
    });

    const duesRes = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/billing/admin/pending-dues',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(duesRes.statusCode, 200, duesRes.body);
    const dues = JSON.parse(duesRes.body).data;
    const row = dues.find((d) => d.patientId === patientId);
    assert.ok(row, 'Patient must appear in Admin pending dues queue');
    assert.strictEqual(row.unbilledTotal, 26000);
    assert.strictEqual(row.departmentTotals.ICU, 8500);
    assert.strictEqual(row.departmentTotals.OT, 15000);
    assert.strictEqual(row.departmentTotals.BLOOD_BANK, 2500);

    const callRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/patients/${patientId}/guardian-call-log`,
      headers: { Authorization: `Bearer ${adminToken}` },
      payload: {
        contactName: 'Ramesh Verma (Father)',
        contactPhone: '+919876500991',
        callStatus: 'CALLED_INFORMED',
        pendingAmountSnapshot: 26000,
        promisedAmount: 10000,
        notes: 'Guardian informed about ICU, OT, and Blood Bank bill; will pay ₹10,000 at Cashier.'
      }
    });
    assert.strictEqual(callRes.statusCode, 201, callRes.body);
    assert.strictEqual(JSON.parse(callRes.body).data.callStatus, 'CALLED_INFORMED');
  });

  it('4. Strict Cashier-Only RBAC blocks non-cashiers from collecting payment & opening cashier sessions', async () => {
    const cashierToken = makeToken({
      userId: '55555555-5555-4555-8555-555555555555',
      roles: ['CASHIER'],
      permissions: ['billing:invoices:read', 'billing:invoices:create', 'billing:payments:read', 'billing:payments:create']
    });

    const invRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/invoices',
      headers: { Authorization: `Bearer ${cashierToken}` },
      payload: {
        patientId,
        encounterId,
        items: [
          { serviceName: 'ICU Ventilator Support (Day 1)', category: 'ICU', quantity: 1, unitPrice: 8500 },
          { serviceName: 'OT Theatre & Anaesthesia Charges', category: 'OT', quantity: 1, unitPrice: 15000 },
          { serviceName: 'PRBC Blood Unit', category: 'BLOOD_BANK', quantity: 1, unitPrice: 2500 }
        ]
      }
    });
    assert.strictEqual(invRes.statusCode, 201, invRes.body);
    invoiceId = JSON.parse(invRes.body).data.id;

    // Non-cashiers must be denied 403 on payment collection!
    const deniedRoles = [
      { roles: ['DOCTOR'], permissions: ['clinical:read', 'clinical:write', 'billing:invoices:read', 'billing:invoices:create'] },
      { roles: ['RECEPTIONIST'], permissions: ['patients:read', 'billing:invoices:read', 'billing:invoices:create'] },
      { roles: ['PHARMACIST'], permissions: ['pharmacy:dispense', 'pharmacy:read'] },
      { roles: ['LAB_TECHNICIAN'], permissions: ['lab:orders:read', 'lab:results:create'] }
    ];
    for (const dr of deniedRoles) {
      const tok = makeToken({ userId: TEST_SEEDS.STAFF_ID_A, ...dr });
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/partner/billing/invoices/${invoiceId}/payments`,
        headers: { Authorization: `Bearer ${tok}` },
        payload: { amount: 1000, paymentMode: 'CASH' }
      });
      assert.strictEqual(res.statusCode, 403, `${dr.roles[0]} must be blocked from collecting payments`);
    }

    // Lab Tech must also be blocked from opening a Cashier session!
    const labTok = makeToken({
      userId: TEST_SEEDS.STAFF_ID_A,
      roles: ['LAB_TECHNICIAN'],
      permissions: ['lab:orders:read']
    });
    const sessDenied = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/billing/cashier/sessions/open',
      headers: { Authorization: `Bearer ${labTok}` },
      payload: { openingBalance: 1000 }
    });
    assert.strictEqual(sessDenied.statusCode, 403, 'LAB_TECHNICIAN must be blocked from opening cashier sessions');

    // Cashier collects ₹10,000 partial payment legitimately
    const payRes = await app.inject({
      method: 'POST',
      url: `/api/v1/partner/billing/invoices/${invoiceId}/payments`,
      headers: { Authorization: `Bearer ${cashierToken}` },
      payload: { amount: 10000, paymentMode: 'UPI', transactionReference: 'UPI-TEST-991100' }
    });
    assert.strictEqual(payRes.statusCode, 201, payRes.body);
    const payBody = JSON.parse(payRes.body).data;
    assert.ok(payBody.receiptNumber, 'Official receipt number must be generated');
    assert.strictEqual(payBody.paidAmount, 10000);
    assert.strictEqual(payBody.balanceDue, 16000);
    // Ensure payment recorded real cashier userId instead of hardcoded 'Billing Cashier'
    assert.strictEqual(payBody.payments[0].collectedBy, '55555555-5555-4555-8555-555555555555');
  });

  it('5. Patient / Guardian App sees live itemized bill by department, Cashier receipt & Admin call log; IDOR blocked', async () => {
    const patientToken = makeToken({
      userId: patientId,
      roles: ['PATIENT'],
      permissions: ['patient:record:view'],
      phone: patientPhone
    });

    const ledgerRes = await app.inject({
      method: 'GET',
      url: `/api/v1/patient/billing/ledger?patientId=${patientId}&mobileNumber=${patientPhone}`,
      headers: { Authorization: `Bearer ${patientToken}` }
    });
    assert.strictEqual(ledgerRes.statusCode, 200, ledgerRes.body);
    const ledger = JSON.parse(ledgerRes.body).data;
    const deptNames = ledger.departmentSummary.map((d) => d.department);
    assert.ok(deptNames.includes('ICU'));
    assert.ok(deptNames.includes('OT'));
    assert.ok(deptNames.includes('BLOOD_BANK'));
    assert.strictEqual(ledger.totals.totalPaid, 10000);
    assert.ok(ledger.payments.length === 1 && ledger.payments[0].receiptNumber);
    assert.ok(ledger.guardianCallLogs.length >= 1);

    // IDOR check: another patient's token must be denied 403
    const otherToken = makeToken({
      userId: otherPatientId,
      roles: ['PATIENT'],
      permissions: ['patient:record:view'],
      phone: otherPhone
    });
    const idorRes = await app.inject({
      method: 'GET',
      url: `/api/v1/patient/billing/ledger?patientId=${patientId}`,
      headers: { Authorization: `Bearer ${otherToken}` }
    });
    assert.strictEqual(idorRes.statusCode, 403, 'Cross-patient ledger read must be blocked with 403');
  });
});
