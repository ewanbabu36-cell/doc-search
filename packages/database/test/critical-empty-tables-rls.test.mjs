import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';

const rawDbUrl = process.env.DATABASE_URL || '';
const ADMIN_DB_URL =
  process.env.MIGRATION_DATABASE_URL ||
  (rawDbUrl && !rawDbUrl.includes('docsearch_app')
    ? rawDbUrl
    : 'postgresql://postgres:password@127.0.0.1:5432/docsearch');
const APP_DB_URL = 'postgresql://docsearch_app:docsearch_app_secure_pass@127.0.0.1:5432/docsearch';

function computeSig(secret, tenantId, branchId = '', isSuper = false) {
  const payload = `${tenantId || ''}:${branchId || ''}:${isSuper ? 'true' : 'false'}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

async function setAppContext(client, secret, tenantId, branchId = '', isSuper = false) {
  const sig = computeSig(secret, tenantId, branchId, isSuper);
  const res = await client.query('SELECT core.verify_and_set_context($1, $2, $3, $4) AS verified', [
    tenantId || '',
    branchId || '',
    Boolean(isSuper),
    sig
  ]);
  assert.equal(res.rows[0].verified, true, 'HMAC RLS context verification must succeed');
}

test('Migration 0079 persistent tables enforce FORCE RLS and isolate Tenant A vs Tenant B', async () => {
  const admin = new pg.Client({ connectionString: ADMIN_DB_URL });
  const app = new pg.Client({ connectionString: APP_DB_URL });
  await admin.connect();
  await app.connect();

  const tenantA = crypto.randomUUID();
  const tenantB = crypto.randomUUID();
  const suffix = tenantA.slice(0, 8);

  const targetTables = [
    ['clinical', 'three_way_po_discrepancies'],
    ['clinical', 'rop_inventory_items'],
    ['clinical', 'facility_antibiograms'],
    ['clinical', 'sepsis_assessments'],
    ['clinical', 'patient_dose_logs'],
    ['clinical', 'telemedicine_sessions'],
    ['clinical', 'pacs_studies'],
    ['core', 'webhook_replay_ledger']
  ];

  try {
    // 1. Verify RLS enabled + forced on all 8 migration-0079 tables
    for (const [schema, table] of targetTables) {
      const r = await admin.query(
        `SELECT c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname = $2`,
        [schema, table]
      );
      assert.equal(r.rows.length, 1, `Table ${schema}.${table} must exist`);
      assert.equal(r.rows[0].relrowsecurity, true, `${schema}.${table} must have RLS enabled`);
      assert.equal(r.rows[0].relforcerowsecurity, true, `${schema}.${table} must have FORCE RLS`);
    }

    const secRow = await admin.query('SELECT secret FROM core.context_secrets WHERE id = 1');
    const secret = secRow.rows[0]?.secret;
    assert.ok(secret, 'core.context_secrets must hold active secret');

    // 2. Insert synthetic tenants + 1 row per clinical 0079 table for Tenant A
    await admin.query(
      `INSERT INTO core.tenants (id, name, slug, type, status, created_at, updated_at)
       VALUES ($1, 'RLS Test A', $3, 'hospital', 'active', NOW(), NOW()),
              ($2, 'RLS Test B', $4, 'hospital', 'active', NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [tenantA, tenantB, `rls-0079-a-${suffix}`, `rls-0079-b-${suffix}`]
    );

    await admin.query(`INSERT INTO clinical.three_way_po_discrepancies (tenant_id, discrepancy_id, po_number, grn_number, invoice_number, vendor_name, vendor_gstin, item_name, sku, po_quantity, po_unit_price, po_total, grn_quantity, grn_date, billed_quantity, billed_unit_price, billed_total, variance_amount, variance_percent, exception_type, tolerance_status) VALUES ($1, $2, 'PO1', 'GRN1', 'INV1', 'Vendor', '27AAACC1209L1Z1', 'Item', 'SKU1', 10, 100, 1000, 10, '2027-01-01', 10, 105, 1050, 50, 5, 'PRICE_VARIANCE', 'EXCEEDS_TOLERANCE')`, [tenantA, `DISC-${suffix}`]);
    await admin.query(`INSERT INTO clinical.rop_inventory_items (tenant_id, sku, item_name, category, current_stock, daily_velocity, lead_time_days, safety_stock, reorder_point, recommended_order_qty, preferred_vendor) VALUES ($1, $2, 'Item', 'CRITICAL_DRUG', 10, 5, 2, 5, 15, 50, 'Vendor')`, [tenantA, `SKU-${suffix}`]);
    await admin.query(`INSERT INTO clinical.facility_antibiograms (tenant_id, facility_id, facility_name, period_year, total_specimens_tested, pathogens_json) VALUES ($1, $2, 'Fac A', 2027, 10, '[]'::jsonb)`, [tenantA, `fac-${suffix}`]);
    await admin.query(`INSERT INTO clinical.sepsis_assessments (tenant_id, patient_id, uhid, age_years, score_type, score_value, max_score, alert_level, deterioration_trend, vitals_json, recommendation) VALUES ($1, $2, 'UHID-T1', 50, 'qSOFA', 2, 3, 'CRITICAL_SEPSIS_CODE', 'DETERIORATING', '{}'::jsonb, 'Escalate')`, [tenantA, `pat-${suffix}`]);
    await admin.query(`INSERT INTO clinical.patient_dose_logs (tenant_id, patient_id, patient_phone, dose_id, status) VALUES ($1, $2, $3, 'dose-1', 'TAKEN')`, [tenantA, `pat-${suffix}`, `90${suffix.slice(0, 8)}`]);
    await admin.query(`INSERT INTO clinical.telemedicine_sessions (tenant_id, call_id, doctor_name, patient_name) VALUES ($1, $2, 'Dr Test', 'Patient Test')`, [tenantA, `CALL-${suffix}`]);
    await admin.query(`INSERT INTO clinical.pacs_studies (tenant_id, study_instance_uid, modality) VALUES ($1, $2, 'CR')`, [tenantA, `1.2.3.4.${suffix}`]);

    // 3. Query as docsearch_app under Tenant B -> MUST see 0 rows in all 7 clinical tables
    await app.query('BEGIN');
    await setAppContext(app, secret, tenantB, '', false);
    for (const [, tbl] of targetTables.slice(0, 7)) {
      const res = await app.query(`SELECT count(*)::int AS cnt FROM clinical.${tbl}`);
      assert.equal(res.rows[0].cnt, 0, `Tenant B MUST see 0 rows in clinical.${tbl}`);
    }
    await app.query('COMMIT');

    // 4. Query as docsearch_app under Tenant A -> MUST see 1 row in all 7 clinical tables
    await app.query('BEGIN');
    await setAppContext(app, secret, tenantA, '', false);
    for (const [, tbl] of targetTables.slice(0, 7)) {
      const res = await app.query(`SELECT count(*)::int AS cnt FROM clinical.${tbl}`);
      assert.equal(res.rows[0].cnt, 1, `Tenant A MUST see 1 row in clinical.${tbl}`);
    }
    await app.query('COMMIT');

    // 5. Verify Tenant B cannot spoof INSERT with Tenant A's tenant_id (WITH CHECK)
    await app.query('BEGIN');
    await setAppContext(app, secret, tenantB, '', false);
    await assert.rejects(
      () => app.query(`INSERT INTO clinical.telemedicine_sessions (tenant_id, call_id, doctor_name, patient_name) VALUES ($1, $2, 'Spoof', 'Spoof')`, [tenantA, `SPOOF-${suffix}`]),
      /row-level security/i
    );
    await app.query('ROLLBACK');

    // 6. Verify critical previously-empty domain tables enforce FORCE RLS too
    const critTables = await admin.query(`
      SELECT table_schema, table_name FROM information_schema.tables
      WHERE table_schema = 'clinical'
        AND (table_name LIKE 'ot_%' OR table_name LIKE 'surgery_%' OR table_name LIKE 'blood_%'
             OR table_name LIKE 'dietary_%' OR table_name LIKE 'hai_%'
             OR table_name IN ('biomedical_waste_logs', 'emergency_mlc_cases', 'patient_consents', 'radiology_orders', 'radiology_modalities'))
      ORDER BY table_name
    `);
    assert.ok(critTables.rows.length >= 20, 'Expected >=20 critical domain tables in clinical schema');
    for (const row of critTables.rows) {
      const rls = await admin.query(
        `SELECT c.relrowsecurity, c.relforcerowsecurity,
                EXISTS (SELECT 1 FROM information_schema.columns ic WHERE ic.table_schema=$1 AND ic.table_name=$2 AND ic.column_name='tenant_id') AS has_tenant
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname=$1 AND c.relname=$2`,
        [row.table_schema, row.table_name]
      );
      if (rls.rows[0]?.has_tenant) {
        assert.equal(rls.rows[0].relrowsecurity, true, `${row.table_schema}.${row.table_name} must enable RLS`);
        assert.equal(rls.rows[0].relforcerowsecurity, true, `${row.table_schema}.${row.table_name} must FORCE RLS`);
      }
    }
  } finally {
    await admin.query('DELETE FROM core.tenants WHERE id = ANY($1)', [[tenantA, tenantB]]).catch(() => {});
    await app.end().catch(() => {});
    await admin.end().catch(() => {});
  }
});

test('Migration ledger matches journal (80/80)', async () => {
  const journal = JSON.parse(fs.readFileSync('packages/database/migrations/meta/_journal.json', 'utf8'));
  const admin = new pg.Client({ connectionString: ADMIN_DB_URL });
  await admin.connect();
  try {
    const r = await admin.query('SELECT count(*)::int AS cnt FROM drizzle.__drizzle_migrations');
    assert.equal(r.rows[0].cnt, journal.entries.length, `DB migrations (${r.rows[0].cnt}) must equal journal (${journal.entries.length})`);
  } finally {
    await admin.end();
  }
});
