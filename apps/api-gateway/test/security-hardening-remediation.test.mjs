import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../dist/app.js';
import { whatsAppEngagementService } from '../dist/services/partner/WhatsAppEngagementService.js';
import { signJwt, generateTotpCode } from '@docsearch/auth';
import {
  setupTestDatabase,
  TEST_SEEDS,
  getDatabase,
  withSecurityContext,
  patients,
  patientContacts,
  operationalStaff,
  users,
  userRoles,
  roles as rolesTable,
  eq
} from '@docsearch/database';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

const MASTER_SECRET = process.env['JWT_SECRET'] || 'docsearch_master_jwt_secret_dev_32char_key_only';
const ISSUER = 'docsearch-api';
const AUDIENCE = 'docsearch-platform';

function makeJwt(overrides = {}) {
  return signJwt(
    {
      sub: overrides.sub || crypto.randomUUID(),
      userId: overrides.userId || overrides.sub || crypto.randomUUID(),
      email: overrides.email || 'auditor@docsearch.health',
      actorEmail: overrides.email || 'auditor@docsearch.health',
      tenantId: overrides.tenantId || TEST_SEEDS.TENANT_A,
      branchId: overrides.branchId || TEST_SEEDS.BRANCH_A,
      roles: overrides.roles || ['BILLING_EXECUTIVE'],
      permissions: overrides.permissions || ['*'],
      iss: ISSUER,
      aud: AUDIENCE,
      ...overrides
    },
    { secret: MASTER_SECRET, expiresInSeconds: 3600, issuer: ISSUER, audience: AUDIENCE }
  );
}

describe('Post-Remediation Security Hardening Verification Suite', () => {
  let app;
  let db;
  const uniq = `${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
  let patientAPhone = `98${uniq}`;
  let patientBPhone = `97${uniq}`;
  let patientAId = crypto.randomUUID();
  let patientBId = crypto.randomUUID();
  let patientAJwt;

  before(async () => {
    await setupTestDatabase();
    db = getDatabase();
    app = await buildApp();
    await app.ready();

    await withSecurityContext(
      db,
      {
        tenantId: TEST_SEEDS.TENANT_A,
        branchId: TEST_SEEDS.BRANCH_A,
        userId: TEST_SEEDS.STAFF_ID_A,
        actorEmail: 'security.test@docsearch.health',
        isSuperAdmin: true
      },
      async (tx) => {
        await tx.insert(patients).values({
          id: patientAId,
          tenantId: TEST_SEEDS.TENANT_A,
          partnerId: TEST_SEEDS.PARTNER_ID_A,
          organizationId: TEST_SEEDS.ORG_ID_A,
          branchId: TEST_SEEDS.FACILITY_ID_A,
          uhid: `UHID-SEC-A-${Date.now().toString().slice(-5)}`,
          mrn: `MRN-SEC-A-${Date.now().toString().slice(-5)}`,
          patientCode: `PAT-SEC-A-${Date.now().toString().slice(-5)}`,
          firstName: 'Aarav',
          lastName: 'Victim',
          gender: 'MALE',
          dateOfBirth: '1990-01-01',
          metadata: { phone: `+91${patientAPhone}` }
        });
        await tx.insert(patientContacts).values({
          id: crypto.randomUUID(),
          tenantId: TEST_SEEDS.TENANT_A,
          partnerId: TEST_SEEDS.PARTNER_ID_A,
          patientId: patientAId,
          primaryMobile: `+91${patientAPhone}`
        });

        await tx.insert(patients).values({
          id: patientBId,
          tenantId: TEST_SEEDS.TENANT_A,
          partnerId: TEST_SEEDS.PARTNER_ID_A,
          organizationId: TEST_SEEDS.ORG_ID_A,
          branchId: TEST_SEEDS.FACILITY_ID_A,
          uhid: `UHID-SEC-B-${Date.now().toString().slice(-5)}`,
          mrn: `MRN-SEC-B-${Date.now().toString().slice(-5)}`,
          patientCode: `PAT-SEC-B-${Date.now().toString().slice(-5)}`,
          firstName: 'Bhavna',
          lastName: 'Target',
          gender: 'FEMALE',
          dateOfBirth: '1992-05-05',
          metadata: { phone: `+91${patientBPhone}` }
        });
        await tx.insert(patientContacts).values({
          id: crypto.randomUUID(),
          tenantId: TEST_SEEDS.TENANT_A,
          partnerId: TEST_SEEDS.PARTNER_ID_A,
          patientId: patientBId,
          primaryMobile: `+91${patientBPhone}`
        });
      }
    );

    patientAJwt = signJwt(
      {
        sub: patientAId,
        role: 'PATIENT',
        phone: patientAPhone,
        tenantId: TEST_SEEDS.TENANT_A,
        type: 'patient_session',
        iss: ISSUER,
        aud: AUDIENCE
      },
      { secret: MASTER_SECRET, expiresInSeconds: 3600, issuer: ISSUER, audience: AUDIENCE }
    );
  });

  after(async () => {
    await app?.close();
  });

  test('1. [C-01] Patient OTP verify rejects selectedPatientId belonging to another phone (403 IDOR defense)', async () => {
    const reqOtpA = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/auth/request-otp',
      headers: { 'content-type': 'application/json' },
      payload: { mobileNumber: patientAPhone }
    });
    assert.equal(reqOtpA.statusCode, 200);
    const otpBodyA = JSON.parse(reqOtpA.payload);
    assert.ok(otpBodyA.devOtp);

    // Legitimate: claiming own patientAId succeeds with 200
    const validRes = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/auth/verify-otp',
      headers: { 'content-type': 'application/json' },
      payload: {
        mobileNumber: patientAPhone,
        otp: otpBodyA.devOtp,
        selectedPatientId: patientAId
      }
    });
    assert.equal(validRes.statusCode, 200);
    const validBody = JSON.parse(validRes.payload);
    assert.equal(validBody.patient?.id, patientAId);
    assert.ok(typeof validBody.token === 'string' && validBody.token.startsWith('PAT-'));

    // Attack: Patient B completes OTP for phone B and attempts to claim Patient A UUID via selectedPatientId
    const reqOtpB = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/auth/request-otp',
      headers: { 'content-type': 'application/json' },
      payload: { mobileNumber: patientBPhone }
    });
    assert.equal(reqOtpB.statusCode, 200);
    const otpBodyB = JSON.parse(reqOtpB.payload);
    assert.ok(otpBodyB.devOtp);

    const takeoverRes = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/auth/verify-otp',
      headers: { 'content-type': 'application/json' },
      payload: {
        mobileNumber: patientBPhone,
        otp: otpBodyB.devOtp,
        selectedPatientId: patientAId
      }
    });
    assert.equal(takeoverRes.statusCode, 403, `Expected 403 IDOR block, got ${takeoverRes.statusCode}: ${takeoverRes.payload}`);
  });

  test('2. [H-01/H-02] Patient ABHA & Lab PDF enforce header/cookie auth, reject ?token= query param, and block non-PATIENT tokens', async () => {
    const staffJwt = signJwt(
      {
        sub: crypto.randomUUID(),
        role: 'DOCTOR',
        roles: ['DOCTOR'],
        phone: patientAPhone,
        tenantId: TEST_SEEDS.TENANT_A,
        iss: ISSUER,
        aud: AUDIENCE
      },
      { secret: MASTER_SECRET, expiresInSeconds: 3600, issuer: ISSUER, audience: AUDIENCE }
    );

    const noAuthAbha = await app.inject({
      method: 'GET',
      url: '/api/v1/patient/abha/records'
    });
    assert.equal(noAuthAbha.statusCode, 401);

    const staffAbha = await app.inject({
      method: 'GET',
      url: '/api/v1/patient/abha/records',
      headers: { authorization: `Bearer ${staffJwt}` }
    });
    assert.equal(staffAbha.statusCode, 403);

    const patientAbha = await app.inject({
      method: 'GET',
      url: '/api/v1/patient/abha/records',
      headers: { authorization: `Bearer ${patientAJwt}` }
    });
    assert.equal(patientAbha.statusCode, 200);
    const abhaData = JSON.parse(patientAbha.payload);
    assert.equal(abhaData.success, true);
    assert.ok(Array.isArray(abhaData.records));

    // Query-string JWT leakage must not authenticate lab report PDF endpoint
    const queryTokenRes = await app.inject({
      method: 'GET',
      url: `/api/v1/patient/lab-reports/00000000-0000-4000-8000-000000000123/pdf?token=${encodeURIComponent(patientAJwt)}`
    });
    assert.equal(queryTokenRes.statusCode, 401);
  });

  test('3. [H-03] Billing soundbox webhook rejects anonymous requests and accepts valid billing staff or secret header', async () => {
    const origSecret = process.env['UPI_SOUNDBOX_WEBHOOK_SECRET'];
    try {
      process.env['UPI_SOUNDBOX_WEBHOOK_SECRET'] = 'test_soundbox_secret_9a8b7c6d';

      const anonRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner/billing/soundbox-webhook',
        headers: { 'content-type': 'application/json' },
        payload: { txnRef: 'UPI-ANON-001', amount: 500, status: 'SUCCESS' }
      });
      assert.equal(anonRes.statusCode, 401);

      const badSecretRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner/billing/soundbox-webhook',
        headers: {
          'content-type': 'application/json',
          'x-soundbox-secret': 'wrong_secret'
        },
        payload: { txnRef: 'UPI-BAD-001', amount: 500, status: 'SUCCESS' }
      });
      assert.equal(badSecretRes.statusCode, 401);

      const validSecretRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner/billing/soundbox-webhook',
        headers: {
          'content-type': 'application/json',
          'x-soundbox-secret': 'test_soundbox_secret_9a8b7c6d'
        },
        payload: { txnRef: 'UPI-VALID-001', amount: 500, status: 'SUCCESS' }
      });
      assert.equal(validSecretRes.statusCode, 200);

      const doctorToken = makeJwt({ roles: ['DOCTOR'] });
      const doctorRes = await app.inject({
        method: 'POST',
        url: '/api/v1/partner/billing/soundbox-webhook',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${doctorToken}`
        },
        payload: { txnRef: 'UPI-DOC-001', amount: 500, status: 'SUCCESS' }
      });
      assert.equal(doctorRes.statusCode, 403);
    } finally {
      if (origSecret === undefined) delete process.env['UPI_SOUNDBOX_WEBHOOK_SECRET'];
      else process.env['UPI_SOUNDBOX_WEBHOOK_SECRET'] = origSecret;
    }
  });

  test('4. [H-04] WhatsApp service rejects removed default secret and webhook fails closed when META_WA_APP_SECRET is set', async () => {
    const payload = JSON.stringify({ fromPhone: '+919820154321', text: 'STATUS' });
    const forgedSig =
      'sha256=' +
      crypto.createHmac('sha256', 'docsearch_wa_app_secret_prod_64char_token_value').update(payload).digest('hex');
    assert.equal(whatsAppEngagementService.verifyHmacSignature(payload, forgedSig, ''), false);

    const origWaSecret = process.env['META_WA_APP_SECRET'];
    const origNodeEnv = process.env['NODE_ENV'];
    try {
      process.env['META_WA_APP_SECRET'] = 'real_meta_wa_app_secret_xyz123';

      const unsignedRes = await app.inject({
        method: 'POST',
        url: `/api/v1/partner/whatsapp/webhook?tenantId=${TEST_SEEDS.TENANT_A}`,
        headers: { 'content-type': 'application/json' },
        payload
      });
      assert.equal(unsignedRes.statusCode, 401);

      const validSig = 'sha256=' + crypto.createHmac('sha256', 'real_meta_wa_app_secret_xyz123').update(payload).digest('hex');
      const signedRes = await app.inject({
        method: 'POST',
        url: `/api/v1/partner/whatsapp/webhook?tenantId=${TEST_SEEDS.TENANT_A}`,
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': validSig
        },
        payload
      });
      assert.equal(signedRes.statusCode, 200);

      // Fail closed with 503 if NODE_ENV=production and META_WA_APP_SECRET is missing
      delete process.env['META_WA_APP_SECRET'];
      process.env['NODE_ENV'] = 'production';
      const unconfiguredProd = await app.inject({
        method: 'POST',
        url: `/api/v1/partner/whatsapp/webhook?tenantId=${TEST_SEEDS.TENANT_A}`,
        headers: { 'content-type': 'application/json' },
        payload
      });
      assert.equal(unconfiguredProd.statusCode, 503);
    } finally {
      if (origWaSecret === undefined) delete process.env['META_WA_APP_SECRET'];
      else process.env['META_WA_APP_SECRET'] = origWaSecret;
      if (origNodeEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = origNodeEnv;
    }
  });

  test('5. [H-05/H-06/H-07] Telegram, Notification, ABDM webhooks fail closed and dispatch enforces staff roles', async () => {
    const origTg = process.env['TELEGRAM_WEBHOOK_SECRET'];
    const origNotif = process.env['NOTIFICATION_WEBHOOK_SECRET'];
    const origAbdm = process.env['ABDM_CALLBACK_SECRET'];
    try {
      process.env['TELEGRAM_WEBHOOK_SECRET'] = 'tg_secret_test_123';
      process.env['NOTIFICATION_WEBHOOK_SECRET'] = 'notif_secret_test_123';
      process.env['ABDM_CALLBACK_SECRET'] = 'abdm_secret_test_123';

      const tgFail = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/telegram/webhook',
        headers: { 'content-type': 'application/json' },
        payload: { update_id: 1 }
      });
      assert.equal(tgFail.statusCode, 401);

      const tgOk = await app.inject({
        method: 'POST',
        url: '/api/v1/integrations/telegram/webhook',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'tg_secret_test_123'
        },
        payload: { update_id: 2 }
      });
      assert.equal(tgOk.statusCode, 200);

      const notifFail = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/notifications/twilio',
        headers: { 'content-type': 'application/json' },
        payload: { MessageSid: 'SM1', MessageStatus: 'delivered' }
      });
      assert.equal(notifFail.statusCode, 401);

      const notifOk = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/notifications/twilio',
        headers: {
          'content-type': 'application/json',
          'x-webhook-secret': 'notif_secret_test_123'
        },
        payload: { MessageSid: 'SM1', MessageStatus: 'delivered' }
      });
      assert.equal(notifOk.statusCode, 200);

      const abdmFail = await app.inject({
        method: 'POST',
        url: '/api/v1/abdm/callback/v0.5/care-contexts/on-discover',
        headers: { 'content-type': 'application/json' },
        payload: { requestId: 'req-1' }
      });
      assert.equal(abdmFail.statusCode, 401);

      const dispatchAnon = await app.inject({
        method: 'POST',
        url: '/api/v1/notifications/dispatch',
        headers: { 'content-type': 'application/json' },
        payload: { recipientPhone: '9811002201', channel: 'SMS', templateId: 'OPD_REMINDER' }
      });
      assert.equal(dispatchAnon.statusCode, 401);

      const dispatchPatientToken = await app.inject({
        method: 'POST',
        url: '/api/v1/notifications/dispatch',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${patientAJwt}`
        },
        payload: { recipientPhone: '9811002201', channel: 'SMS', templateId: 'OPD_REMINDER' }
      });
      assert.equal(dispatchPatientToken.statusCode, 401);

      const patientRoleStaffShapeJwt = makeJwt({ roles: ['PATIENT'] });
      const dispatchPatient = await app.inject({
        method: 'POST',
        url: '/api/v1/notifications/dispatch',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${patientRoleStaffShapeJwt}`
        },
        payload: { recipientPhone: '9811002201', channel: 'SMS', templateId: 'OPD_REMINDER' }
      });
      assert.equal(dispatchPatient.statusCode, 403);
    } finally {
      if (origTg === undefined) delete process.env['TELEGRAM_WEBHOOK_SECRET'];
      else process.env['TELEGRAM_WEBHOOK_SECRET'] = origTg;
      if (origNotif === undefined) delete process.env['NOTIFICATION_WEBHOOK_SECRET'];
      else process.env['NOTIFICATION_WEBHOOK_SECRET'] = origNotif;
      if (origAbdm === undefined) delete process.env['ABDM_CALLBACK_SECRET'];
      else process.env['ABDM_CALLBACK_SECRET'] = origAbdm;
    }
  });

  test('6. [M-01] Lab QR report verification enforces commercial/auth boundary and denies forged tokens against PostgreSQL', async () => {
    const anonRes = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/lab/verify-report/FORGED-FAKE-REPORT-999999'
    });
    assert.equal(anonRes.statusCode, 401);

    const partnerJwt = makeJwt({ roles: ['PARTNER_ADMIN'], tenantId: TEST_SEEDS.TENANT_A, branchId: TEST_SEEDS.FACILITY_ID_A });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/partner/lab/verify-report/FORGED-FAKE-REPORT-999999',
      headers: { authorization: `Bearer ${partnerJwt}` }
    });
    assert.equal(res.statusCode, 404);
    const body = JSON.parse(res.payload);
    assert.equal(body.success, false);
    assert.equal(body.data?.isAuthentic, false);
  });

  test('7. [H-08/C-02] Staff creation/auth remediations eliminate default passwords, plaintext metadata secrets, and HOSPITAL_ADMIN auto-escalation', async () => {
    const staffRepoSource = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/api-gateway/src/repositories/partner/StaffAdministrationRepository.ts'),
      'utf8'
    );
    assert.equal(staffRepoSource.includes("|| '123456'"), false, 'Hardcoded 123456 password fallback must be removed');
    assert.equal(staffRepoSource.includes("roles: [mappedRole, 'HOSPITAL_ADMIN']"), false, 'Auto HOSPITAL_ADMIN privilege escalation must be removed');

    const partnerRoutesSource = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/api-gateway/src/routes/company/partner.routes.ts'),
      'utf8'
    );
    assert.equal(partnerRoutesSource.includes("'PartnerPass2026!'"), false, 'Hardcoded PartnerPass2026! password must be removed');

    // Verify staff provisioning persists passwordHash rather than plaintext password in operational_staff metadata
    const email = `sec.nurse.${Date.now()}@docsearch.health`;
    const adminToken = makeJwt({
      roles: ['PARTNER_ADMIN'],
      permissions: ['*'],
      tenantId: TEST_SEEDS.TENANT_A,
      branchId: TEST_SEEDS.FACILITY_ID_A
    });
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/staff',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`
      },
      payload: {
        fullName: 'Nurse Kavita Verify',
        workEmail: email,
        workPhone: '+919876500112',
        staffType: 'NURSE',
        primaryRole: 'STAFF_NURSE',
        department: 'Nursing'
      }
    });
    assert.ok([200, 201].includes(createRes.statusCode), `Expected staff creation success, got ${createRes.statusCode}: ${createRes.payload}`);

    await withSecurityContext(
      db,
      {
        tenantId: TEST_SEEDS.TENANT_A,
        branchId: TEST_SEEDS.BRANCH_A,
        userId: TEST_SEEDS.STAFF_ID_A,
        actorEmail: 'security.test@docsearch.health',
        isSuperAdmin: true
      },
      async (tx) => {
        const [staffRow] = await tx
          .select()
          .from(operationalStaff)
          .where(eq(operationalStaff.workEmail, email))
          .limit(1);
        assert.ok(staffRow, 'Staff record must exist in PostgreSQL');
        const meta = staffRow.metadata || {};
        assert.equal('password' in meta, false, 'Plaintext password must not be stored in operational_staff.metadata');
        assert.ok(
          typeof meta.passwordHash === 'string' && meta.passwordHash.startsWith('$scrypt$'),
          'Salted scrypt hash should be persisted'
        );

        const [userRow] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
        assert.ok(userRow, 'User account must be persisted in core.users');
        const userMeta = userRow.metadata || {};
        const assigned = await tx
          .select({ roleName: rolesTable.name })
          .from(userRoles)
          .innerJoin(rolesTable, eq(userRoles.roleId, rolesTable.id))
          .where(eq(userRoles.userId, userRow.id));
        const assignedNames = assigned.map((r) => String(r.roleName || '').toUpperCase());
        const metaRoles = Array.isArray(userMeta.roles) ? userMeta.roles.map((r) => String(r).toUpperCase()) : [];
        assert.equal(assignedNames.includes('HOSPITAL_ADMIN'), false, 'Staff account must not receive auto HOSPITAL_ADMIN assignment');
        assert.equal(metaRoles.includes('HOSPITAL_ADMIN'), false, 'Staff metadata must not receive auto HOSPITAL_ADMIN escalation');
      }
    );
  });

  test('8. [M-02/H-09] Frontend print XSS escaping, mobile backup/cleartext hardening & PACS ingress lockdown verified', () => {
    const dialogSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/partner-platform/src/components/dialogs/CreateStaffDialog.tsx'),
      'utf8'
    );
    assert.ok(dialogSrc.includes('const escapeHtml ='), 'CreateStaffDialog must define escapeHtml helper');
    assert.ok(dialogSrc.includes('${escapeHtml('), 'CreateStaffDialog must escape printable HTML fields');
    assert.equal(dialogSrc.includes('window.onload ='), false, 'Inline window.onload HTML script tag must not exist');

    const uidSvcSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/partner-platform/src/services/unique-identifier-service.ts'),
      'utf8'
    );
    assert.ok(uidSvcSrc.includes(".replace(/</g, '&lt;')"), 'SVG barcode generator must XML-escape label text');

    const androidManifest = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/patient-app/android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    assert.ok(androidManifest.includes('android:allowBackup="false"'), 'AndroidManifest must disable allowBackup');

    const netSec = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/patient-app/android/app/src/main/res/xml/network_security_config.xml'),
      'utf8'
    );
    const baseSection = netSec.split('<debug-overrides>')[0] || '';
    assert.equal(baseSection.includes('certificates src="user"'), false, 'Release network security config must not trust user CAs');

    assert.equal(
      fs.existsSync(path.join(REPO_ROOT, 'deploy/pgbouncer/userlist.txt')),
      false,
      'Plaintext deploy/pgbouncer/userlist.txt must stay removed'
    );

    const nginxConf = fs.readFileSync(
      path.join(REPO_ROOT, 'docker/nginx/nginx-production-ingress.conf'),
      'utf8'
    );
    assert.ok(nginxConf.includes('location = /pacs/api/v1/pacs/simulate-modality-push'), 'NGINX must deny PACS simulator in production');
  });

  test('9. [GAP-09A] God-Mode Vault MFA rejects forged/missing TOTP & Master Key and verifies valid RFC 6238 consensus when configured', async () => {
    const superAdminJwt = makeJwt({
      sub: crypto.randomUUID(),
      roles: ['SUPER_ADMIN'],
      isSuperAdmin: true,
      tenantId: '00000000-0000-4000-8000-000000000000',
      permissions: ['*']
    });

    const missingCredsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company/godmode/vault/authorize',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${superAdminJwt}`
      },
      payload: {
        challengeCode: 'VAULT-NUCLEAR-TEST1234',
        totpCode: '123'
      }
    });
    assert.equal(missingCredsRes.statusCode, 400);

    const origMaster = process.env['FOUNDER_MASTER_KEY'];
    const origTotp = process.env['FOUNDER_TOTP_SECRET'];
    try {
      delete process.env['FOUNDER_MASTER_KEY'];
      delete process.env['FOUNDER_TOTP_SECRET'];
      const unconfiguredRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/authorize',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: {
          challengeCode: 'VAULT-NUCLEAR-TEST1234',
          founderMasterKey: 'arbitrary-key',
          totpCode: '123456'
        }
      });
      assert.equal(unconfiguredRes.statusCode, 503);

      // Base32 RFC 4648 test secret ("JBSWY3DPEHPK3PXP")
      process.env['FOUNDER_MASTER_KEY'] = 'TestFounderMasterKey_2026!';
      process.env['FOUNDER_TOTP_SECRET'] = 'JBSWY3DPEHPK3PXP';

      const wrongKeyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/authorize',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: {
          challengeCode: 'VAULT-NUCLEAR-TEST1234',
          founderMasterKey: 'wrong-key',
          totpCode: '000000'
        }
      });
      assert.equal(wrongKeyRes.statusCode, 401);

      // Generate valid RFC 6238 TOTP for JBSWY3DPEHPK3PXP
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
      let bits = '';
      for (const ch of 'JBSWY3DPEHPK3PXP') {
        bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
      }
      const keyBytes = [];
      for (let i = 0; i + 8 <= bits.length; i += 8) keyBytes.push(parseInt(bits.slice(i, i + 8), 2));
      const keyBuf = Buffer.from(keyBytes);
      const step = Math.floor(Date.now() / 1000 / 30);
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(step));
      const hmac = crypto.createHmac('sha1', keyBuf).update(counter).digest();
      const offset = hmac[hmac.length - 1] & 0x0f;
      const validTotp = String(
        (((hmac[offset] & 0x7f) << 24) |
          ((hmac[offset + 1] & 0xff) << 16) |
          ((hmac[offset + 2] & 0xff) << 8) |
          (hmac[offset + 3] & 0xff)) %
          1_000_000
      ).padStart(6, '0');

      const fakeChallengeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/authorize',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: {
          challengeCode: 'VAULT-NUCLEAR-DOESNOTEXIST',
          founderMasterKey: 'TestFounderMasterKey_2026!',
          totpCode: validTotp
        }
      });
      assert.equal(fakeChallengeRes.statusCode, 404, `Non-existent challenge must fail closed with 404, got ${fakeChallengeRes.statusCode}`);

      // Issue real challenge -> authorize once (200) -> replay blocked (404)
      const challengeCreateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/request-destructive-action',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: { actionType: 'SYSTEM_AUDIT_DRILL' }
      });
      assert.equal(challengeCreateRes.statusCode, 201);
      const { challengeCode } = JSON.parse(challengeCreateRes.payload);
      assert.ok(challengeCode);

      const authOkRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/authorize',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: {
          challengeCode,
          founderMasterKey: 'TestFounderMasterKey_2026!',
          totpCode: validTotp
        }
      });
      assert.equal(authOkRes.statusCode, 200, `Valid dual-key challenge must authorize 200, got ${authOkRes.statusCode}: ${authOkRes.payload}`);

      const replayChallengeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/company/godmode/vault/authorize',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${superAdminJwt}`
        },
        payload: {
          challengeCode,
          founderMasterKey: 'TestFounderMasterKey_2026!',
          totpCode: validTotp
        }
      });
      assert.equal(replayChallengeRes.statusCode, 404, 'Replaying consumed challenge must fail closed with 404');
    } finally {
      if (origMaster !== undefined) process.env['FOUNDER_MASTER_KEY'] = origMaster;
      else delete process.env['FOUNDER_MASTER_KEY'];
      if (origTotp !== undefined) process.env['FOUNDER_TOTP_SECRET'] = origTotp;
      else delete process.env['FOUNDER_TOTP_SECRET'];
    }
  });

  test('10. [GAP-05A/05B] SSRF guards block IMDS, private IPs, and remote hardware bridge agents', async () => {
    const superAdminJwt = makeJwt({
      sub: crypto.randomUUID(),
      roles: ['SUPER_ADMIN'],
      isSuperAdmin: true,
      tenantId: '00000000-0000-4000-8000-000000000000',
      permissions: ['*']
    });

    const imdsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company/integration/webhooks/dispatch-test',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${superAdminJwt}`
      },
      payload: {
        targetUrl: 'http://169.254.169.254/latest/meta-data/',
        secret: 'ephemeral-test-secret-001'
      }
    });
    assert.ok([400, 403].includes(imdsRes.statusCode), `IMDS SSRF must be blocked, got ${imdsRes.statusCode}`);

    const localhostRes = await app.inject({
      method: 'POST',
      url: '/api/v1/company/integration/webhooks/dispatch-test',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${superAdminJwt}`
      },
      payload: {
        targetUrl: 'http://127.0.0.1:4000/api/v1/health',
        secret: 'ephemeral-test-secret-001'
      }
    });
    assert.ok([400, 403].includes(localhostRes.statusCode), `Loopback SSRF must be blocked, got ${localhostRes.statusCode}`);

    const adminJwt = makeJwt({
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*'],
      tenantId: TEST_SEEDS.TENANT_A,
      branchId: TEST_SEEDS.FACILITY_ID_A
    });
    const hwSsrfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/hardware/printer/test-receipt',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminJwt}`
      },
      payload: {
        agentUrl: 'http://169.254.169.254:80/latest/meta-data'
      }
    });
    assert.ok([400, 403].includes(hwSsrfRes.statusCode), `Hardware bridge SSRF must be blocked, got ${hwSsrfRes.statusCode}`);
  });

  test('11. [GAP-04A/04B] Compliance document upload & WhatsApp send-parchi reject spoofed magic bytes and extension mismatches', async () => {
    const adminJwt = makeJwt({
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*'],
      tenantId: TEST_SEEDS.TENANT_A,
      branchId: TEST_SEEDS.FACILITY_ID_A
    });

    const htmlSpoofRes = await app.inject({
      method: 'POST',
      url: '/api/v1/compliance/documents/upload',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminJwt}`
      },
      payload: {
        documentTypeCode: 'DOC_DEGREE_MBBS_MD',
        fileName: 'xss_payload.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 34,
        fileBase64: Buffer.from('<script>alert(document.domain)</script>').toString('base64')
      }
    });
    assert.equal(htmlSpoofRes.statusCode, 400, `Expected 400 for fake PDF magic bytes, got ${htmlSpoofRes.statusCode}: ${htmlSpoofRes.payload}`);

    const extMismatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/compliance/documents/upload',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminJwt}`
      },
      payload: {
        documentTypeCode: 'DOC_DEGREE_MBBS_MD',
        fileName: 'degree.html',
        mimeType: 'application/pdf',
        fileSizeBytes: 12,
        fileBase64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64')
      }
    });
    assert.equal(extMismatchRes.statusCode, 400, `Expected 400 for extension/MIME mismatch, got ${extMismatchRes.statusCode}`);

    const doctorJwt = makeJwt({
      roles: ['DOCTOR'],
      permissions: ['*'],
      tenantId: TEST_SEEDS.TENANT_A,
      branchId: TEST_SEEDS.FACILITY_ID_A
    });
    const fakeParchiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/communication/whatsapp/send-parchi',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${doctorJwt}`
      },
      payload: {
        toPhone: '9876543210',
        fileName: 'malicious.exe',
        base64Pdf: Buffer.from('MZ_NOT_A_PDF').toString('base64')
      }
    });
    assert.equal(fakeParchiRes.statusCode, 400, `Expected 400 for invalid Parchi PDF signature, got ${fakeParchiRes.statusCode}`);
  });

  test('12. [GAP-17A/15B] WhatsApp Cloud API webhooks fail closed when unconfigured or unsigned', async () => {
    const origSecret = process.env['WHATSAPP_APP_SECRET'];
    const origVerify = process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN'];
    try {
      delete process.env['WHATSAPP_APP_SECRET'];
      delete process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN'];

      const verifyUnconf = await app.inject({
        method: 'GET',
        url: '/api/v1/communication/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=any&hub.challenge=12345'
      });
      assert.equal(verifyUnconf.statusCode, 503);

      const postUnconf = await app.inject({
        method: 'POST',
        url: '/api/v1/communication/whatsapp/webhook',
        headers: { 'content-type': 'application/json' },
        payload: { entry: [] }
      });
      assert.equal(postUnconf.statusCode, 503);

      process.env['WHATSAPP_APP_SECRET'] = 'wa_test_app_secret_987654';
      const forgedSig = await app.inject({
        method: 'POST',
        url: '/api/v1/communication/whatsapp/webhook',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': 'sha256=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
        },
        payload: { entry: [] }
      });
      assert.equal(forgedSig.statusCode, 401);
    } finally {
      if (origSecret !== undefined) process.env['WHATSAPP_APP_SECRET'] = origSecret;
      else delete process.env['WHATSAPP_APP_SECRET'];
      if (origVerify !== undefined) process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN'] = origVerify;
      else delete process.env['WHATSAPP_WEBHOOK_VERIFY_TOKEN'];
    }
  });

  test('13. [GAP-03A] Cookie-authenticated state-changing requests enforce CSRF double-submit & origin protection', async () => {
    const billingJwt = makeJwt({
      roles: ['HOSPITAL_ADMIN'],
      permissions: ['*'],
      tenantId: TEST_SEEDS.TENANT_A,
      branchId: TEST_SEEDS.FACILITY_ID_A
    });

    const csrfToken = crypto.randomBytes(16).toString('hex');
    // 1. Disallowed cross-origin CORS blocked cleanly with 403
    const evilOriginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/hardware/printer/test-receipt',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil-attacker.example.com',
        'x-csrf-token': csrfToken,
        cookie: `docsearch_auth_token=${encodeURIComponent(billingJwt)}; docsearch_csrf_token=${csrfToken}`
      },
      payload: { headerText: 'CORS Attack' }
    });
    assert.equal(evilOriginRes.statusCode, 403, `Expected 403 CORS denial, got ${evilOriginRes.statusCode}: ${evilOriginRes.payload}`);

    // 2. Same-origin cookie-authenticated state change without x-csrf-token header blocked with 403
    const missingCsrfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/hardware/printer/test-receipt',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:5174',
        cookie: `docsearch_auth_token=${encodeURIComponent(billingJwt)}; docsearch_csrf_token=${csrfToken}`
      },
      payload: { headerText: 'CSRF Attack' }
    });
    assert.equal(missingCsrfRes.statusCode, 403, `Expected 403 CSRF rejection, got ${missingCsrfRes.statusCode}: ${missingCsrfRes.payload}`);

    const validCsrfRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partner/hardware/printer/test-receipt',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
        cookie: `docsearch_auth_token=${encodeURIComponent(billingJwt)}; docsearch_csrf_token=${csrfToken}`
      },
      payload: { headerText: 'Authorized Cookie Call' }
    });
    assert.notEqual(validCsrfRes.statusCode, 403, `Matching CSRF header & cookie must pass CSRF guard, got ${validCsrfRes.statusCode}`);
  });

  test('14. [GAP-08A] Password policy rejects weak passwords and login issues HttpOnly + CSRF cookies', async () => {
    const weakChangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { 'content-type': 'application/json' },
      payload: {
        email: 'weak.user@docsearch.health',
        currentPassword: 'OldPassword!23',
        newPassword: '12345678'
      }
    });
    assert.equal(weakChangeRes.statusCode, 400, `Expected 400 for common weak password, got ${weakChangeRes.statusCode}`);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: {
        email: 'founder@docsearch.health',
        password: process.env['DEMO_FOUNDER_PASS'] || 'Admin@2026!'
      }
    });
    if (loginRes.statusCode === 200) {
      const setCookies = loginRes.headers['set-cookie'];
      const cookieList = Array.isArray(setCookies) ? setCookies : setCookies ? [String(setCookies)] : [];
      assert.ok(cookieList.some((c) => c.startsWith('docsearch_auth_token=') && c.includes('HttpOnly') && c.includes('SameSite=Lax')), 'Login must set HttpOnly SameSite=Lax session cookie');
      assert.ok(cookieList.some((c) => c.startsWith('docsearch_csrf_token=') && c.includes('SameSite=Lax')), 'Login must set docsearch_csrf_token cookie');
    }
  });

  test('15. [GAP-17B] Razorpay payment webhook rejects stale timestamps, unconfigured 503, and deduplicates replays', async () => {
    const origWebhookSecret = process.env['RAZORPAY_WEBHOOK_SECRET'];
    try {
      delete process.env['RAZORPAY_WEBHOOK_SECRET'];
      const unconfRes = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/razorpay',
        headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'abc' },
        payload: { event: 'payment.captured' }
      });
      assert.equal(unconfRes.statusCode, 503);

      const secret = 'rzp_test_webhook_secret_2026';
      process.env['RAZORPAY_WEBHOOK_SECRET'] = secret;

      const staleBody = JSON.stringify({
        event: 'payment.captured',
        created_at: Math.floor(Date.now() / 1000) - 90000,
        payload: { payment: { entity: { id: 'pay_stale', notes: {} } } }
      });
      const staleSig = crypto.createHmac('sha256', secret).update(staleBody).digest('hex');
      const staleRes = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/razorpay',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': staleSig
        },
        payload: staleBody
      });
      assert.equal(staleRes.statusCode, 400, `Expected 400 for stale webhook timestamp, got ${staleRes.statusCode}`);

      // Valid unhandled event replay test -> first 200 ok, second 200 duplicate_ignored if processed
      const evtPayload = JSON.stringify({
        event: 'payment.captured',
        created_at: Math.floor(Date.now() / 1000),
        payload: { payment: { entity: { id: `pay_replay_${Date.now()}`, notes: { tenantId: TEST_SEEDS.TENANT_A } } } }
      });
      const validSig = crypto.createHmac('sha256', secret).update(evtPayload).digest('hex');
      const evtId = `evt_replay_${Date.now()}`;
      const firstRes = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/razorpay',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': validSig,
          'x-razorpay-event-id': evtId
        },
        payload: evtPayload
      });
      const secondRes = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/razorpay',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': validSig,
          'x-razorpay-event-id': evtId
        },
        payload: evtPayload
      });
      if (firstRes.statusCode === 200) {
        assert.equal(secondRes.statusCode, 200);
        const replayBody = JSON.parse(secondRes.payload);
        assert.equal(replayBody.isDuplicate, true);
      }
    } finally {
      if (origWebhookSecret !== undefined) process.env['RAZORPAY_WEBHOOK_SECRET'] = origWebhookSecret;
      else delete process.env['RAZORPAY_WEBHOOK_SECRET'];
    }
  });

  test('16. [GAP-16A/18B/15A] NGINX headers, inline print handlers, default staff PIN, and /health/detailed prod auth verified', async () => {
    const dialogSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/partner-platform/src/components/dialogs/CreateStaffDialog.tsx'),
      'utf8'
    );
    assert.equal(dialogSrc.includes("useState('123456')"), false, 'CreateStaffDialog must not default password state to 123456');

    const welcomePdfSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/company-platform/src/utils/partnerWelcomeKitPdf.ts'),
      'utf8'
    );
    assert.equal(welcomePdfSrc.includes('onclick="window.print()"'), false, 'Welcome Kit PDF must not emit inline onclick handler');

    const defaultNginx = fs.readFileSync(path.join(REPO_ROOT, 'docker/nginx/default.conf'), 'utf8');
    const sharedNginxHeaders = fs.readFileSync(path.join(REPO_ROOT, 'docker/nginx/security-headers.conf'), 'utf8');
    assert.equal(defaultNginx.includes("script-src 'self' 'unsafe-inline'"), false, 'NGINX default.conf must not allow script-src unsafe-inline');
    assert.equal(sharedNginxHeaders.includes("script-src 'self' 'unsafe-inline'"), false, 'NGINX security-headers.conf must not allow script-src unsafe-inline');
    assert.ok(sharedNginxHeaders.includes('X-XSS-Protection "0"'), 'NGINX security-headers.conf must set modern X-XSS-Protection 0');

    const origEnv = process.env['NODE_ENV'];
    try {
      process.env['NODE_ENV'] = 'production';
      const unauthHealthRes = await app.inject({
        method: 'GET',
        url: '/api/v1/health/detailed'
      });
      assert.equal(unauthHealthRes.statusCode, 401, '/api/v1/health/detailed must reject unauthenticated requests in production');
    } finally {
      process.env['NODE_ENV'] = origEnv;
    }
  });

  test('17. [GAP-09B] Interactive TOTP MFA enrollment, login challenge, ticket isolation, replay blocking, recovery codes & disable verified', async () => {
    const mfaEmail = `mfa.admin.${Date.now()}@docsearch.health`;
    const mfaPass = 'MfaStrongPass!2026';
    const { realAuthService } = await import('../dist/services/core/RealAuthService.js');

    const registered = realAuthService.registerPartnerUserCredential({
      email: mfaEmail,
      plainPassword: mfaPass,
      firstName: 'Mfa',
      lastName: 'Tester',
      tenantName: 'MFA Test Hospital',
      organizationType: 'HOSPITAL',
      roles: ['HOSPITAL_ADMIN'],
      status: 'ACTIVE'
    });
    await realAuthService.flushPendingWrites();

    // 1. Login before MFA enabled yields full session token
    const preLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: mfaEmail, password: mfaPass }
    });
    assert.equal(preLogin.statusCode, 200, `Pre-MFA login failed: ${preLogin.payload}`);
    const preToken = JSON.parse(preLogin.payload).data.accessToken;
    assert.ok(preToken);

    // 2. Enroll MFA
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enroll',
      headers: { authorization: `Bearer ${preToken}` }
    });
    assert.equal(enrollRes.statusCode, 200, `MFA enroll failed: ${enrollRes.payload}`);
    const { secret, otpauthUri } = JSON.parse(enrollRes.payload).data;
    assert.ok(secret && otpauthUri.startsWith('otpauth://totp/'));

    // 3. Reject invalid code during enrollment confirmation
    const badConfirm = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-enrollment',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${preToken}` },
      payload: { totpCode: '000000' }
    });
    assert.equal(badConfirm.statusCode, 401);

    // 4. Confirm enrollment using valid RFC 6238 code (step -1 so next step 0 is fresh for login test)
    const enrollStepCode = generateTotpCode(secret, { counterOffset: -1 });
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-enrollment',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${preToken}` },
      payload: { totpCode: enrollStepCode }
    });
    assert.equal(confirmRes.statusCode, 200, `MFA confirm failed: ${confirmRes.payload}`);
    const recoveryCodes = JSON.parse(confirmRes.payload).data.recoveryCodes;
    assert.equal(recoveryCodes.length, 8);

    // 5. Subsequent password login MUST return mfaRequired:true and NO accessToken/cookie
    const mfaLoginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: mfaEmail, password: mfaPass }
    });
    assert.equal(mfaLoginRes.statusCode, 200);
    const mfaLoginBody = JSON.parse(mfaLoginRes.payload);
    assert.equal(mfaLoginBody.data?.mfaRequired, true);
    assert.equal(mfaLoginBody.data?.accessToken, undefined, 'Must not emit accessToken before MFA verification');
    assert.equal(mfaLoginRes.headers['set-cookie'], undefined, 'Must not set auth cookie before MFA verification');
    const mfaTicket = mfaLoginBody.data?.mfaTicket;
    assert.ok(mfaTicket);

    // 6. mfaTicket MUST NOT authenticate regular protected API endpoints
    const ticketAbuseRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${mfaTicket}` }
    });
    assert.equal(ticketAbuseRes.statusCode, 401, 'mfaTicket must be rejected on regular API routes');

    // 7. Replaying enrollment step code must be rejected (401)
    const replayEnrollCodeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-login',
      headers: { 'content-type': 'application/json' },
      payload: { mfaTicket, totpCode: enrollStepCode }
    });
    assert.equal(replayEnrollCodeRes.statusCode, 401, 'Replaying consumed TOTP step must fail closed');

    // 8. Valid fresh TOTP step succeeds (200) & sets HttpOnly + CSRF cookies
    const loginTotp = generateTotpCode(secret, { counterOffset: 0 });
    const verifyLoginOk = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-login',
      headers: { 'content-type': 'application/json' },
      payload: { mfaTicket, totpCode: loginTotp }
    });
    assert.equal(verifyLoginOk.statusCode, 200, `MFA login verify failed: ${verifyLoginOk.payload}`);
    const verifyLoginBody = JSON.parse(verifyLoginOk.payload);
    assert.ok(verifyLoginBody.data?.accessToken);
    assert.equal(verifyLoginBody.data?.mfaMethod, 'TOTP');
    const loginCookies = verifyLoginOk.headers['set-cookie'];
    assert.ok((Array.isArray(loginCookies) ? loginCookies : [String(loginCookies)]).some((c) => c.startsWith('docsearch_auth_token=') && c.includes('HttpOnly')));

    // 9. Recovery code succeeds once, replay fails 401
    const rc0 = recoveryCodes[0];
    const rcOk = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-login',
      headers: { 'content-type': 'application/json' },
      payload: { mfaTicket, recoveryCode: rc0 }
    });
    assert.equal(rcOk.statusCode, 200);
    assert.equal(JSON.parse(rcOk.payload).data?.mfaMethod, 'RECOVERY_CODE');

    const rcReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/verify-login',
      headers: { 'content-type': 'application/json' },
      payload: { mfaTicket, recoveryCode: rc0 }
    });
    assert.equal(rcReplay.statusCode, 401, 'Recovery code must be single-use');

    // 10. Disable MFA requires valid password + unused recovery code / TOTP
    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${verifyLoginBody.data.accessToken}` },
      payload: { password: mfaPass, recoveryCode: recoveryCodes[1] }
    });
    assert.equal(disableRes.statusCode, 200);
    assert.ok(registered);
  });

  test('18. [GAP-01A] High-risk routes enforce strict Zod request validation (400 on malformed bodies)', async () => {
    const superAdminJwt = makeJwt({
      sub: crypto.randomUUID(),
      roles: ['SUPER_ADMIN'],
      isSuperAdmin: true,
      tenantId: '00000000-0000-4000-8000-000000000000',
      permissions: ['*']
    });

    const badWebhook = await app.inject({
      method: 'POST',
      url: '/api/v1/company/integration/webhooks/dispatch-test',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${superAdminJwt}` },
      payload: { targetUrl: 'not-a-valid-url' }
    });
    assert.equal(badWebhook.statusCode, 400);

    const badParchi = await app.inject({
      method: 'POST',
      url: '/api/v1/communication/whatsapp/send-parchi',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${superAdminJwt}` },
      payload: { toPhone: '123', base64Pdf: 'abc' }
    });
    assert.equal(badParchi.statusCode, 400);

    const badVaultReq = await app.inject({
      method: 'POST',
      url: '/api/v1/company/godmode/vault/request-destructive-action',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${superAdminJwt}` },
      payload: { actionType: 'INVALID_ACTION' }
    });
    assert.equal(badVaultReq.statusCode, 400);

    const badApproval = await app.inject({
      method: 'POST',
      url: '/api/v1/company/approvals/submit',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${superAdminJwt}` },
      payload: { entityType: '' }
    });
    assert.equal(badApproval.statusCode, 400);
  });

  test('19. [GAP-14A] Frontend API clients & login views wire credentials:include, CSRF headers, and MFA verify step', () => {
    const partnerClient = fs.readFileSync(path.join(REPO_ROOT, 'apps/partner-platform/src/services/api-client.ts'), 'utf8');
    const companyClient = fs.readFileSync(path.join(REPO_ROOT, 'apps/company-platform/src/services/api-client.ts'), 'utf8');
    const founderLogin = fs.readFileSync(path.join(REPO_ROOT, 'apps/company-platform/src/components/auth/FounderLogin.tsx'), 'utf8');
    const staffLogin = fs.readFileSync(path.join(REPO_ROOT, 'apps/partner-platform/src/components/auth/HospitalStaffLogin.tsx'), 'utf8');

    for (const [name, src] of [['partner api-client', partnerClient], ['company api-client', companyClient]]) {
      assert.ok(src.includes('docsearch_csrf_token'), `${name} must read docsearch_csrf_token cookie`);
      assert.ok(src.includes("headers['x-csrf-token']"), `${name} must attach x-csrf-token on mutations`);
      assert.ok(src.includes("credentials: options.credentials || 'include'"), `${name} must send credentials include`);
    }
    for (const [name, src] of [['FounderLogin', founderLogin], ['HospitalStaffLogin', staffLogin]]) {
      assert.ok(src.includes("credentials: 'include'"), `${name} must pass credentials: 'include'`);
      assert.ok(src.includes('/api/v1/auth/mfa/verify-login'), `${name} must handle MFA login verification step`);
    }
  });

  test('20. [WORLD-STD] Redis rate-limit wiring, webhook Zod/quotas, parameterized idempotency, REQUIRE_ADMIN_MFA, minimal health & CI supply chain verified', async () => {
    const securitySrc = fs.readFileSync(path.join(REPO_ROOT, 'apps/api-gateway/src/plugins/security.ts'), 'utf8');
    assert.ok(securitySrc.includes("nameSpace: 'docsearch:rl:'"), 'Rate limiter must support Redis namespace');
    assert.ok(securitySrc.includes('skipOnError: true'), 'Rate limiter must fail-open on transient Redis errors');
    assert.ok(securitySrc.includes('webhook:${request.ip}'), 'Webhooks must use a dedicated rate-limit bucket');

    const idempSrc = fs.readFileSync(path.join(REPO_ROOT, 'apps/api-gateway/src/plugins/idempotency.ts'), 'utf8');
    assert.equal(idempSrc.includes(".replace(/'/g, \"''\")"), false, 'idempotency.ts must not use manual SQL quote escaping');

    const bankViewSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'apps/company-platform/src/components/billing/CompanyCorporateBankSettingsView.tsx'),
      'utf8'
    );
    assert.equal(/\bprompt\(/.test(bankViewSrc), false, 'CompanyCorporateBankSettingsView must not use native browser prompt()');
    assert.ok(bankViewSrc.includes('x-csrf-token'), 'CompanyCorporateBankSettingsView must send x-csrf-token on mutations');

    const deployWorkflow = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/deploy.yml'), 'utf8');
    assert.ok(deployWorkflow.includes('BACKUP_ENCRYPTION_KEY'), 'deploy.yml must fail closed without BACKUP_ENCRYPTION_KEY');

    const dockerWorkflow = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/docker-publish.yml'), 'utf8');
    assert.ok(dockerWorkflow.includes('aquasecurity/trivy-action@v0.36.0'), 'Trivy action must be pinned to verified v0.36.0 tag');
    assert.equal(dockerWorkflow.includes('trivy-action@master'), false, 'Trivy action must not float on @master');

    const deployScript = fs.readFileSync(path.join(REPO_ROOT, 'deploy/deploy-production.sh'), 'utf8');
    assert.equal(deployScript.includes('curl -fsSL https://get.docker.com'), false, 'deploy-production.sh must not pipe remote scripts to sh');

    // Public reliability health must not leak internal DB/queue metadata to unauthenticated callers
    const pubHealth = await app.inject({ method: 'GET', url: '/api/v1/hq/reliability/health' });
    assert.equal(pubHealth.statusCode, 200);
    const pubHealthBody = JSON.parse(pubHealth.payload);
    assert.equal('database' in pubHealthBody, false, 'Unauthenticated health check must not expose database telemetry');
    assert.equal('queues' in pubHealthBody, false, 'Unauthenticated health check must not expose queue telemetry');

    // REQUIRE_ADMIN_MFA=true blocks privileged admin without TOTP on protected routes, but still allows /api/v1/auth/mfa/*
    const prevRequireMfa = process.env['REQUIRE_ADMIN_MFA'];
    try {
      process.env['REQUIRE_ADMIN_MFA'] = 'true';
      const unenrolledAdminJwt = makeJwt({
        sub: crypto.randomUUID(),
        roles: ['SUPER_ADMIN'],
        isSuperAdmin: true,
        tenantId: '00000000-0000-4000-8000-000000000000',
        permissions: ['*']
      });
      const blockedAdmin = await app.inject({
        method: 'GET',
        url: '/api/v1/company/admin/internal-employees',
        headers: { authorization: `Bearer ${unenrolledAdminJwt}` }
      });
      assert.equal(blockedAdmin.statusCode, 403);
      assert.ok(blockedAdmin.payload.includes('MFA_ENROLLMENT_REQUIRED'));

      const mfaStatusAllowed = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/mfa/status',
        headers: { authorization: `Bearer ${unenrolledAdminJwt}` }
      });
      assert.equal(mfaStatusAllowed.statusCode, 200);
    } finally {
      if (prevRequireMfa === undefined) delete process.env['REQUIRE_ADMIN_MFA'];
      else process.env['REQUIRE_ADMIN_MFA'] = prevRequireMfa;
    }

    // Correlation x-request-id echoed on response
    const corrRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'req-world-std-001' }
    });
    assert.equal(corrRes.headers['x-request-id'], 'req-world-std-001');
  });

  test('21. [FREE-MODE] 100% Free Subscription-Less Mode removes paywalls/seat caps while preserving KYC, kill-switch, and profile boundaries', async () => {
    const prevFreeEnv = process.env['FREE_PLATFORM_MODE'];
    delete process.env['FREE_PLATFORM_MODE'];
    try {
      const { entitlementService } = await import('../dist/services/company/EntitlementService.js');
      const { partnerAccountService } = await import('../dist/services/partner/PartnerAccountService.js');
      const { licenseRepository } = await import('../dist/repositories/company/LicenseRepository.js');
      const { monetizationEngineService } = await import('../dist/services/company/MonetizationEngineService.js');
      const { launchOfferCampaignService } = await import('../dist/services/core/LaunchOfferCampaignService.js');

      assert.equal(monetizationEngineService.getGlobalConfig().globalFreeModeEnabled, true);
      assert.equal(launchOfferCampaignService.getCampaign().originalPriceInr, 0);
      assert.equal(launchOfferCampaignService.getCampaign().discountedPriceInr, 0);

      // 1. Verified tenant with ZERO license row still gets free AI Copilot & unlimited limits
      const noLicenseTenantId = crypto.randomUUID();
      const freeSession = {
        userId: crypto.randomUUID(),
        tenantId: noLicenseTenantId,
        roles: ['PARTNER_ADMIN'],
        permissions: ['*'],
        dataScope: 'tenant',
        isSuperAdmin: false
      };
      assert.equal(await entitlementService.canAccess(freeSession, 'MODULE_AI_COPILOT'), true);
      assert.equal((await entitlementService.checkDoctorLimit(noLicenseTenantId, 500)).unlimited, true);
      assert.equal((await entitlementService.checkStaffLimit(noLicenseTenantId, 2000)).unlimited, true);
      assert.equal((await entitlementService.checkBedLimit(noLicenseTenantId, 5000)).unlimited, true);
      assert.equal((await entitlementService.checkBranchLimit(noLicenseTenantId, 100)).unlimited, true);

      // 2. PartnerAccountService returns subscription-less lifetime free DTO (₹0, no renewal tenures, unlimited -1)
      const acctDto = await partnerAccountService.getPlanAndFeatures(freeSession);
      assert.equal(acctDto.currentPlan?.code, 'LIFETIME_FREE_SUBSCRIPTIONLESS');
      assert.equal(acctDto.currentPlan?.basePrice, 0);
      assert.equal(acctDto.subscription.billingCycle, 'LIFETIME_FREE');
      assert.equal(acctDto.subscription.isExpired, false);
      assert.equal(acctDto.subscription.availableRenewalTenures.length, 0);
      assert.equal(acctDto.limits.doctorSeats.limit, -1);

      // 3. HTTP route with NO license row succeeds in Free Mode with x-platform-mode header
      const freeJwt = makeJwt({
        sub: freeSession.userId,
        roles: ['PARTNER_ADMIN'],
        permissions: ['*'],
        tenantId: noLicenseTenantId
      });
      const freeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/ai-copilot/overview',
        headers: { authorization: `Bearer ${freeJwt}` }
      });
      assert.equal(freeRes.statusCode, 200);
      assert.equal(freeRes.headers['x-platform-mode'], 'FREE_SUBSCRIPTIONLESS');
      assert.equal(freeRes.headers['x-free-platform-mode'], 'true');

      // 4. Partner profile boundary STILL enforced in Free Mode (PATHOLOGY cannot access PHARMACY_POS)
      const pathSession = {
        ...freeSession,
        partnerType: 'PATHOLOGY'
      };
      assert.equal(await entitlementService.canAccess(pathSession, 'PATHOLOGY_LIMS'), true);
      assert.equal(await entitlementService.canAccess(pathSession, 'PHARMACY_POS'), false);

      // 5. Explicit SUSPENDED license kill-switch STILL blocks even in Free Mode
      const suspendedTenantId = crypto.randomUUID();
      await licenseRepository.create({
        licenseKey: `LIC-FREE-KILL-${Date.now()}`,
        partnerId: suspendedTenantId,
        tenantId: suspendedTenantId,
        subscriptionId: crypto.randomUUID(),
        planId: TEST_SEEDS.PLAN_PRO_ID,
        licenseType: 'COMMERCIAL',
        status: 'SUSPENDED',
        activationStatus: 'SUSPENDED',
        maxConcurrentUsers: 10,
        maxDoctors: 5,
        maxBranches: 1,
        issuedAt: new Date(),
        startDate: new Date(),
        expiryDate: new Date(Date.now() + 86400000),
        signature: 'suspended-kill-switch-sig'
      });
      const suspJwt = makeJwt({
        sub: crypto.randomUUID(),
        roles: ['PARTNER_ADMIN'],
        permissions: ['*'],
        tenantId: suspendedTenantId
      });
      const suspRes = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/ai-copilot/overview',
        headers: { authorization: `Bearer ${suspJwt}` }
      });
      assert.equal(suspRes.statusCode, 403);

      // 6. Switching FREE_PLATFORM_MODE=false immediately restores strict commercial license enforcement
      process.env['FREE_PLATFORM_MODE'] = 'false';
      const paidModeBlocked = await app.inject({
        method: 'GET',
        url: '/api/v1/partner/ai-copilot/overview',
        headers: { authorization: `Bearer ${freeJwt}` }
      });
      assert.equal(paidModeBlocked.statusCode, 403);
    } finally {
      if (prevFreeEnv === undefined) delete process.env['FREE_PLATFORM_MODE'];
      else process.env['FREE_PLATFORM_MODE'] = prevFreeEnv;
    }
  });

  test('22. [ROUND-3] SafeObjectBodySchema blocks prototype pollution/depth abuse, intake/submit requires auth, NGINX & K8s headers hardened', async () => {
    const { parseSafeBody } = await import('../dist/plugins/request-validation.js');

    // Non-object rejected
    assert.throws(() => parseSafeBody(['bad']), /Invalid request body/);
    assert.throws(() => parseSafeBody('string'), /Invalid request body/);

    // Prototype-pollution key rejected
    const protoPayload = JSON.parse('{"__proto__":{"isAdmin":true}}');
    assert.throws(() => parseSafeBody(protoPayload), /Invalid request body/);
    assert.throws(() => parseSafeBody({ constructor: { prototype: {} } }), /Invalid request body/);

    // Excessive nesting depth (>12) rejected
    let deep = { ok: true };
    for (let i = 0; i < 15; i++) deep = { nested: deep };
    assert.throws(() => parseSafeBody(deep), /Invalid request body/);

    // Excessive breadth (>250 keys) rejected
    const wide = {};
    for (let i = 0; i < 260; i++) wide[`k${i}`] = i;
    assert.throws(() => parseSafeBody(wide), /Invalid request body/);

    // Valid object accepted
    const clean = parseSafeBody({ patientName: 'Test', age: 30 });
    assert.equal(clean.patientName, 'Test');

    // Unauthenticated pre-arrival intake must fail closed (401)
    const intakeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/patient/intake/submit',
      headers: { 'content-type': 'application/json' },
      payload: { phone: '9876543210', patientName: 'Unauth Attempt' }
    });
    assert.equal(intakeRes.statusCode, 401, 'Unauthenticated /patient/intake/submit must return 401');

    // NGINX shared security headers include invariant
    const nginxDefault = fs.readFileSync(path.join(REPO_ROOT, 'docker/nginx/default.conf'), 'utf8');
    const nginxHeaders = fs.readFileSync(path.join(REPO_ROOT, 'docker/nginx/security-headers.conf'), 'utf8');
    assert.ok(nginxHeaders.includes('Content-Security-Policy'), 'Shared NGINX headers must include CSP');
    assert.ok(nginxHeaders.includes('X-XSS-Protection "0"'), 'Shared NGINX headers must set modern X-XSS-Protection 0');
    const includeMatches = (nginxDefault.match(/include \/etc\/nginx\/conf\.d\/security-headers\.inc;/g) || []).length;
    assert.ok(includeMatches >= 3, `NGINX default.conf must include security-headers.inc in server + static + SPA locations (found ${includeMatches})`);

    // Kubernetes ConfigMap, Secrets & Ingress invariants
    const k8sCm = fs.readFileSync(path.join(REPO_ROOT, 'k8s/03-configmaps.yaml'), 'utf8');
    const k8sSec = fs.readFileSync(path.join(REPO_ROOT, 'k8s/04-secrets.yaml'), 'utf8');
    const k8sIng = fs.readFileSync(path.join(REPO_ROOT, 'k8s/20-ingress.yaml'), 'utf8');
    assert.ok(k8sCm.includes('FREE_PLATFORM_MODE: "true"'), 'K8s ConfigMap must enable FREE_PLATFORM_MODE');
    assert.ok(k8sCm.includes('REQUIRE_REDIS_IN_PROD: "true"'), 'K8s ConfigMap must enable REQUIRE_REDIS_IN_PROD');
    assert.ok(k8sSec.includes('DATABASE_CONTEXT_SECRET'), 'K8s Secret must declare DATABASE_CONTEXT_SECRET');
    assert.ok(k8sSec.includes('BACKUP_ENCRYPTION_KEY'), 'K8s Secret must declare BACKUP_ENCRYPTION_KEY');
    assert.ok(k8sIng.includes('X-XSS-Protection: 0'), 'K8s Ingress must set X-XSS-Protection: 0');
    assert.ok(k8sIng.includes('X-Frame-Options: DENY'), 'K8s Ingress must set X-Frame-Options: DENY');
    assert.ok(k8sIng.includes('Content-Security-Policy:'), 'K8s Ingress must set Content-Security-Policy');

    // Root README & SECURITY policy present
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'README.md')), 'Root README.md must exist');
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'SECURITY.md')), 'Root SECURITY.md must exist');
  });
});
