import {
  uuid,
  varchar,
  text,
  timestamp,
  jsonb,
  integer,
  numeric,
  boolean,
  index,
  uniqueIndex
} from 'drizzle-orm/pg-core';
import { tenants, coreSchema } from '../core/tenants.js';
import { clinicalSchema, operationalFacilities } from './foundation.js';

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

export const partnerTermsPolicies = clinicalSchema.table(
  'partner_terms_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    policyScope: varchar('policy_scope', { length: 40 }).notNull().default('GLOBAL'),
    title: varchar('title', { length: 255 }).notNull(),
    activeVersionId: uuid('active_version_id'),
    status: varchar('status', { length: 32 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [index('idx_partner_terms_policies_tenant').on(t.tenantId, t.policyScope)]
);

export const partnerTermsVersions = clinicalSchema.table(
  'partner_terms_versions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    policyId: uuid('policy_id').notNull().references(() => partnerTermsPolicies.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    versionNumber: integer('version_number').notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).defaultNow().notNull(),
    effectiveTo: timestamp('effective_to', { withTimezone: true }),
    contentMarkdown: text('content_markdown').notNull(),
    contentSha256: varchar('content_sha256', { length: 64 }).notNull(),
    rulesJson: jsonb('rules_json').default({}).notNull(),
    publishedBy: varchar('published_by', { length: 255 }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
  },
  (t) => [
    uniqueIndex('uq_partner_terms_versions_num').on(t.policyId, t.versionNumber),
    index('idx_partner_terms_versions_tenant').on(t.tenantId, t.status)
  ]
);

/**
 * Pharmacy Galla Shift Handovers & Cash Drawer Reconciliation (Migration 0081)
 */
export const pharmacyGallaHandovers = clinicalSchema.table(
  'pharmacy_galla_handovers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => operationalFacilities.id, { onDelete: 'set null' }),
    handoverNumber: varchar('handover_number', { length: 64 }).notNull(),
    shiftType: varchar('shift_type', { length: 24 }).notNull().default('FULL_DAY'),
    shiftLabel: varchar('shift_label', { length: 120 }).notNull().default('Full Day Shift'),
    handoverDate: varchar('handover_date', { length: 16 }).notNull(),
    outgoingPharmacistName: varchar('outgoing_pharmacist_name', { length: 200 }).notNull(),
    outgoingPharmacistRegNo: varchar('outgoing_pharmacist_reg_no', { length: 100 }),
    incomingPharmacistName: varchar('incoming_pharmacist_name', { length: 200 }),
    incomingPharmacistRegNo: varchar('incoming_pharmacist_reg_no', { length: 100 }),
    openingDrawerFloat: numeric('opening_drawer_float', { precision: 12, scale: 2 }).notNull().default('0.00'),
    cashSalesInflow: numeric('cash_sales_inflow', { precision: 12, scale: 2 }).notNull().default('0.00'),
    upiSalesInflow: numeric('upi_sales_inflow', { precision: 12, scale: 2 }).notNull().default('0.00'),
    cardSalesInflow: numeric('card_sales_inflow', { precision: 12, scale: 2 }).notNull().default('0.00'),
    khataSalesInflow: numeric('khata_sales_inflow', { precision: 12, scale: 2 }).notNull().default('0.00'),
    grossShiftRevenue: numeric('gross_shift_revenue', { precision: 12, scale: 2 }).notNull().default('0.00'),
    shiftInvoiceCount: integer('shift_invoice_count').notNull().default(0),
    pettyCashOutflow: numeric('petty_cash_outflow', { precision: 12, scale: 2 }).notNull().default('0.00'),
    pettyCashRemarks: text('petty_cash_remarks'),
    expectedDrawerCash: numeric('expected_drawer_cash', { precision: 12, scale: 2 }).notNull().default('0.00'),
    actualCountedCash: numeric('actual_counted_cash', { precision: 12, scale: 2 }).notNull().default('0.00'),
    denominationBreakup: jsonb('denomination_breakup').notNull().default({}),
    discrepancy: numeric('discrepancy', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discrepancyStatus: varchar('discrepancy_status', { length: 24 }).notNull().default('BALANCED'),
    notes: text('notes'),
    createdBy: varchar('created_by', { length: 255 }),
    handoverTimestamp: timestamp('handover_timestamp', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('uq_pharmacy_galla_handover_num').on(table.tenantId, table.handoverNumber),
    index('idx_pharmacy_galla_tenant_date').on(table.tenantId, table.handoverDate)
  ]
);

/**
 * Pharmacy Wholesale B2B Customers (Migration 0081)
 */
export const pharmacyWholesaleCustomers = clinicalSchema.table(
  'pharmacy_wholesale_customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => operationalFacilities.id, { onDelete: 'set null' }),
    customerCode: varchar('customer_code', { length: 64 }),
    businessName: varchar('business_name', { length: 255 }).notNull(),
    gstin: varchar('gstin', { length: 20 }),
    stateCode: varchar('state_code', { length: 4 }),
    drugLicense20b: varchar('drug_license_20b', { length: 120 }),
    drugLicense21b: varchar('drug_license_21b', { length: 120 }),
    contactPerson: varchar('contact_person', { length: 200 }),
    phone: varchar('phone', { length: 40 }),
    email: varchar('email', { length: 255 }),
    address: text('address'),
    creditLimit: numeric('credit_limit', { precision: 12, scale: 2 }).notNull().default('0.00'),
    creditDays: integer('credit_days').notNull().default(30),
    currentBalance: numeric('current_balance', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: varchar('status', { length: 24 }).notNull().default('ACTIVE'),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [index('idx_pharm_ws_cust_tenant').on(table.tenantId, table.status)]
);

/**
 * Pharmacy Wholesale B2B Sales Orders (Migration 0081)
 */
export const pharmacyWholesaleSalesOrders = clinicalSchema.table(
  'pharmacy_wholesale_sales_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => operationalFacilities.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id').notNull().references(() => pharmacyWholesaleCustomers.id, { onDelete: 'restrict' }),
    orderNumber: varchar('order_number', { length: 64 }).notNull(),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    itemsJson: jsonb('items_json').notNull().default([]),
    allocationsJson: jsonb('allocations_json').notNull().default([]),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discountTotal: numeric('discount_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    cgstTotal: numeric('cgst_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    sgstTotal: numeric('sgst_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    igstTotal: numeric('igst_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    taxTotal: numeric('tax_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    grandTotal: numeric('grand_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    isInterstate: boolean('is_interstate').notNull().default(false),
    transportMode: varchar('transport_mode', { length: 64 }),
    vehicleNumber: varchar('vehicle_number', { length: 64 }),
    lrNumber: varchar('lr_number', { length: 64 }),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('uq_pharm_ws_orders_num').on(table.tenantId, table.orderNumber),
    index('idx_pharm_ws_orders_tenant_status').on(table.tenantId, table.status)
  ]
);

/**
 * Statutory PC-PNDT Form F Ultrasound Register (Migration 0081)
 */
export const pcpndtFormFRecords = clinicalSchema.table(
  'pcpndt_form_f_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => operationalFacilities.id, { onDelete: 'set null' }),
    orderId: uuid('order_id'),
    formSerialNumber: varchar('form_serial_number', { length: 80 }).notNull(),
    reportMonth: varchar('report_month', { length: 7 }).notNull(),
    facilityPcpndtRegNumber: varchar('facility_pcpndt_reg_number', { length: 100 }).notNull(),
    patientName: varchar('patient_name', { length: 255 }).notNull(),
    patientAge: integer('patient_age').notNull(),
    husbandOrFatherName: varchar('husband_or_father_name', { length: 255 }).notNull(),
    patientAddress: text('patient_address').notNull(),
    patientPhone: varchar('patient_phone', { length: 40 }),
    childrenLivingMale: integer('children_living_male').notNull().default(0),
    childrenLivingFemale: integer('children_living_female').notNull().default(0),
    lmpDate: varchar('lmp_date', { length: 16 }),
    gestationWeeks: integer('gestation_weeks'),
    referringDoctorName: varchar('referring_doctor_name', { length: 255 }).notNull(),
    referringDoctorRegNo: varchar('referring_doctor_reg_no', { length: 100 }).notNull(),
    referringDoctorAddress: text('referring_doctor_address'),
    sonologistName: varchar('sonologist_name', { length: 255 }).notNull(),
    sonologistRegNo: varchar('sonologist_reg_no', { length: 100 }).notNull(),
    procedureIndications: jsonb('procedure_indications').notNull().default([]),
    procedureType: varchar('procedure_type', { length: 120 }).notNull().default('ULTRASONOGRAPHY'),
    procedureDate: varchar('procedure_date', { length: 16 }).notNull(),
    resultSummary: text('result_summary').notNull(),
    mtpAdvised: boolean('mtp_advised').notNull().default(false),
    patientDeclarationSigned: boolean('patient_declaration_signed').notNull().default(false),
    doctorDeclarationSigned: boolean('doctor_declaration_signed').notNull().default(false),
    sexDeterminationProhibitedAck: boolean('sex_determination_prohibited_ack').notNull().default(false),
    status: varchar('status', { length: 32 }).notNull().default('DRAFT'),
    createdBy: varchar('created_by', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => [
    uniqueIndex('uq_pcpndt_form_f_serial').on(table.tenantId, table.formSerialNumber),
    index('idx_pcpndt_form_f_tenant_month').on(table.tenantId, table.reportMonth)
  ]
);

export const termsAcceptanceRecords = clinicalSchema.table(
  'terms_acceptance_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    patientId: uuid('patient_id'),
    referenceType: varchar('reference_type', { length: 40 }).notNull(),
    referenceId: varchar('reference_id', { length: 128 }).notNull(),
    termsVersionId: uuid('terms_version_id').notNull().references(() => partnerTermsVersions.id, { onDelete: 'restrict' }),
    contentSha256: varchar('content_sha256', { length: 64 }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).defaultNow().notNull(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: text('user_agent'),
    channel: varchar('channel', { length: 32 }).notNull().default('PORTAL')
  },
  (t) => [index('idx_terms_accept_tenant_ref').on(t.tenantId, t.referenceType, t.referenceId)]
);
