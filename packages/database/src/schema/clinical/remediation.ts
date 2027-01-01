import {
  uuid,
  varchar,
  text,
  timestamp,
  jsonb,
  integer,
  numeric,
  index,
  uniqueIndex
} from 'drizzle-orm/pg-core';
import { tenants } from '../core/tenants.js';
import { coreSchema } from '../core/tenants.js';
import { clinicalSchema } from './foundation.js';

export const threeWayPoDiscrepancies = clinicalSchema.table(
  'three_way_po_discrepancies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    discrepancyId: varchar('discrepancy_id', { length: 80 }).notNull(),
    poNumber: varchar('po_number', { length: 80 }).notNull(),
    grnNumber: varchar('grn_number', { length: 80 }).notNull(),
    invoiceNumber: varchar('invoice_number', { length: 80 }).notNull(),
    vendorName: varchar('vendor_name', { length: 255 }).notNull(),
    vendorGstin: varchar('vendor_gstin', { length: 32 }).notNull(),
    itemName: varchar('item_name', { length: 255 }).notNull(),
    sku: varchar('sku', { length: 80 }).notNull(),
    poQuantity: integer('po_quantity').notNull(),
    poUnitPrice: numeric('po_unit_price', { precision: 14, scale: 2 }).notNull(),
    poTotal: numeric('po_total', { precision: 14, scale: 2 }).notNull(),
    grnQuantity: integer('grn_quantity').notNull(),
    grnDate: varchar('grn_date', { length: 32 }).notNull(),
    billedQuantity: integer('billed_quantity').notNull(),
    billedUnitPrice: numeric('billed_unit_price', { precision: 14, scale: 2 }).notNull(),
    billedTotal: numeric('billed_total', { precision: 14, scale: 2 }).notNull(),
    varianceAmount: numeric('variance_amount', { precision: 14, scale: 2 }).notNull(),
    variancePercent: numeric('variance_percent', { precision: 8, scale: 2 }).notNull(),
    exceptionType: varchar('exception_type', { length: 64 }).notNull(),
    toleranceStatus: varchar('tolerance_status', { length: 40 }).notNull(),
    resolutionStatus: varchar('resolution_status', { length: 48 }).default('PENDING_REVIEW').notNull(),
    creditNoteReference: varchar('credit_note_reference', { length: 80 }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex('uq_three_way_po_tenant_disc').on(t.tenantId, t.discrepancyId),
    index('idx_three_way_po_tenant_status').on(t.tenantId, t.resolutionStatus)
  ]
);

export const ropInventoryItems = clinicalSchema.table(
  'rop_inventory_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    sku: varchar('sku', { length: 80 }).notNull(),
    itemName: varchar('item_name', { length: 255 }).notNull(),
    category: varchar('category', { length: 48 }).notNull(),
    currentStock: integer('current_stock').notNull(),
    dailyVelocity: numeric('daily_velocity', { precision: 12, scale: 2 }).notNull(),
    leadTimeDays: integer('lead_time_days').notNull(),
    safetyStock: integer('safety_stock').notNull(),
    reorderPoint: integer('reorder_point').notNull(),
    recommendedOrderQty: integer('recommended_order_qty').notNull(),
    preferredVendor: varchar('preferred_vendor', { length: 255 }).notNull(),
    status: varchar('status', { length: 32 }).default('SUFFICIENT').notNull(),
    lastPoNumber: varchar('last_po_number', { length: 80 }),
    lastCalculatedAt: timestamp('last_calculated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex('uq_rop_inventory_tenant_sku').on(t.tenantId, t.sku)]
);

export const facilityAntibiograms = clinicalSchema.table(
  'facility_antibiograms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    facilityId: varchar('facility_id', { length: 128 }).notNull(),
    facilityName: varchar('facility_name', { length: 255 }).notNull(),
    periodYear: integer('period_year').notNull(),
    totalSpecimensTested: integer('total_specimens_tested').default(0).notNull(),
    pathogensJson: jsonb('pathogens_json').default([]).notNull(),
    source: varchar('source', { length: 48 }).default('LAB_MICROBIOLOGY_ROLLUP').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex('uq_facility_antibiograms_tenant_fac_year').on(t.tenantId, t.facilityId, t.periodYear)]
);

export const sepsisAssessments = clinicalSchema.table(
  'sepsis_assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: varchar('patient_id', { length: 128 }).notNull(),
    uhid: varchar('uhid', { length: 64 }).notNull(),
    ageYears: integer('age_years').notNull(),
    bedId: varchar('bed_id', { length: 64 }),
    wardName: varchar('ward_name', { length: 128 }),
    scoreType: varchar('score_type', { length: 16 }).notNull(),
    scoreValue: integer('score_value').notNull(),
    maxScore: integer('max_score').notNull(),
    alertLevel: varchar('alert_level', { length: 32 }).notNull(),
    deteriorationTrend: varchar('deterioration_trend', { length: 24 }).notNull(),
    vitalsJson: jsonb('vitals_json').notNull(),
    triggersJson: jsonb('triggers_json').default([]).notNull(),
    bundleJson: jsonb('bundle_json').default([]).notNull(),
    recommendation: text('recommendation').notNull(),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index('idx_sepsis_assessments_tenant_patient').on(t.tenantId, t.patientId, t.evaluatedAt)]
);

export const patientDoseLogs = clinicalSchema.table(
  'patient_dose_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    patientId: varchar('patient_id', { length: 128 }).notNull(),
    patientPhone: varchar('patient_phone', { length: 32 }).notNull(),
    prescriptionId: varchar('prescription_id', { length: 128 }),
    doseId: varchar('dose_id', { length: 128 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    takenAt: varchar('taken_at', { length: 32 }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex('uq_patient_dose_logs_tenant_pat_dose').on(t.tenantId, t.patientPhone, t.doseId)]
);

export const telemedicineSessions = clinicalSchema.table(
  'telemedicine_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    callId: varchar('call_id', { length: 128 }).notNull(),
    doctorName: varchar('doctor_name', { length: 200 }).notNull(),
    patientName: varchar('patient_name', { length: 200 }).notNull(),
    patientPhone: varchar('patient_phone', { length: 32 }).default('').notNull(),
    mrn: varchar('mrn', { length: 64 }).default('').notNull(),
    status: varchar('status', { length: 24 }).default('WAITING').notNull(),
    startTime: timestamp('start_time', { withTimezone: true }).defaultNow().notNull(),
    connectedTime: timestamp('connected_time', { withTimezone: true }),
    endTime: timestamp('end_time', { withTimezone: true }),
    durationSeconds: integer('duration_seconds').default(0).notNull(),
    signalsJson: jsonb('signals_json').default([]).notNull(),
    livePrescriptionJson: jsonb('live_prescription_json'),
    summaryNotes: text('summary_notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex('uq_telemedicine_sessions_tenant_call').on(t.tenantId, t.callId)]
);

export const pacsStudies = clinicalSchema.table(
  'pacs_studies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    studyInstanceUid: varchar('study_instance_uid', { length: 160 }).notNull(),
    patientId: varchar('patient_id', { length: 128 }),
    patientName: varchar('patient_name', { length: 200 }),
    modality: varchar('modality', { length: 32 }),
    studyDate: varchar('study_date', { length: 32 }),
    accessionNumber: varchar('accession_number', { length: 80 }),
    studyDescription: text('study_description'),
    storageUri: text('storage_uri'),
    metadataJson: jsonb('metadata_json').default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [uniqueIndex('uq_pacs_studies_tenant_uid').on(t.tenantId, t.studyInstanceUid)]
);

export const webhookReplayLedger = coreSchema.table(
  'webhook_replay_ledger',
  {
    replayKey: varchar('replay_key', { length: 255 }).primaryKey(),
    provider: varchar('provider', { length: 64 }).notNull(),
    tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index('idx_webhook_replay_expires').on(t.expiresAt)]
);
