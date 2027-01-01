-- ==============================================================================
-- Migration: 0079_remediation_persistent_stores.sql
-- Description: Persistent PostgreSQL 18 RLS-enforced tables replacing in-memory
--              Maps/arrays for 3-Way PO matching, ROP alerts, facility
--              antibiograms, sepsis assessments, patient medication dose logs,
--              telemedicine sessions, PACS study index, and webhook replay ledger.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS "clinical"."three_way_po_discrepancies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "discrepancy_id" varchar(80) NOT NULL,
  "po_number" varchar(80) NOT NULL,
  "grn_number" varchar(80) NOT NULL,
  "invoice_number" varchar(80) NOT NULL,
  "vendor_name" varchar(255) NOT NULL,
  "vendor_gstin" varchar(32) NOT NULL,
  "item_name" varchar(255) NOT NULL,
  "sku" varchar(80) NOT NULL,
  "po_quantity" integer NOT NULL,
  "po_unit_price" numeric(14, 2) NOT NULL,
  "po_total" numeric(14, 2) NOT NULL,
  "grn_quantity" integer NOT NULL,
  "grn_date" varchar(32) NOT NULL,
  "billed_quantity" integer NOT NULL,
  "billed_unit_price" numeric(14, 2) NOT NULL,
  "billed_total" numeric(14, 2) NOT NULL,
  "variance_amount" numeric(14, 2) NOT NULL,
  "variance_percent" numeric(8, 2) NOT NULL,
  "exception_type" varchar(64) NOT NULL,
  "tolerance_status" varchar(40) NOT NULL,
  "resolution_status" varchar(48) DEFAULT 'PENDING_REVIEW' NOT NULL,
  "credit_note_reference" varchar(80),
  "review_notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_three_way_po_tenant_disc" ON "clinical"."three_way_po_discrepancies" ("tenant_id", "discrepancy_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_three_way_po_tenant_status" ON "clinical"."three_way_po_discrepancies" ("tenant_id", "resolution_status");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."rop_inventory_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "sku" varchar(80) NOT NULL,
  "item_name" varchar(255) NOT NULL,
  "category" varchar(48) NOT NULL,
  "current_stock" integer NOT NULL,
  "daily_velocity" numeric(12, 2) NOT NULL,
  "lead_time_days" integer NOT NULL,
  "safety_stock" integer NOT NULL,
  "reorder_point" integer NOT NULL,
  "recommended_order_qty" integer NOT NULL,
  "preferred_vendor" varchar(255) NOT NULL,
  "status" varchar(32) DEFAULT 'SUFFICIENT' NOT NULL,
  "last_po_number" varchar(80),
  "last_calculated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_rop_inventory_tenant_sku" ON "clinical"."rop_inventory_items" ("tenant_id", "sku");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."facility_antibiograms" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "facility_id" varchar(128) NOT NULL,
  "facility_name" varchar(255) NOT NULL,
  "period_year" integer NOT NULL,
  "total_specimens_tested" integer DEFAULT 0 NOT NULL,
  "pathogens_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "source" varchar(48) DEFAULT 'LAB_MICROBIOLOGY_ROLLUP' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_facility_antibiograms_tenant_fac_year" ON "clinical"."facility_antibiograms" ("tenant_id", "facility_id", "period_year");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."sepsis_assessments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "patient_id" varchar(128) NOT NULL,
  "uhid" varchar(64) NOT NULL,
  "age_years" integer NOT NULL,
  "bed_id" varchar(64),
  "ward_name" varchar(128),
  "score_type" varchar(16) NOT NULL,
  "score_value" integer NOT NULL,
  "max_score" integer NOT NULL,
  "alert_level" varchar(32) NOT NULL,
  "deterioration_trend" varchar(24) NOT NULL,
  "vitals_json" jsonb NOT NULL,
  "triggers_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "bundle_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "recommendation" text NOT NULL,
  "evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_sepsis_assessments_tenant_patient" ON "clinical"."sepsis_assessments" ("tenant_id", "patient_id", "evaluated_at");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."patient_dose_logs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "patient_id" varchar(128) NOT NULL,
  "patient_phone" varchar(32) NOT NULL,
  "prescription_id" varchar(128),
  "dose_id" varchar(128) NOT NULL,
  "status" varchar(24) NOT NULL,
  "taken_at" varchar(32),
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_patient_dose_logs_tenant_pat_dose" ON "clinical"."patient_dose_logs" ("tenant_id", "patient_phone", "dose_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."telemedicine_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "call_id" varchar(128) NOT NULL,
  "doctor_name" varchar(200) NOT NULL,
  "patient_name" varchar(200) NOT NULL,
  "patient_phone" varchar(32) DEFAULT '' NOT NULL,
  "mrn" varchar(64) DEFAULT '' NOT NULL,
  "status" varchar(24) DEFAULT 'WAITING' NOT NULL,
  "start_time" timestamp with time zone DEFAULT now() NOT NULL,
  "connected_time" timestamp with time zone,
  "end_time" timestamp with time zone,
  "duration_seconds" integer DEFAULT 0 NOT NULL,
  "signals_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "live_prescription_json" jsonb,
  "summary_notes" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_telemedicine_sessions_tenant_call" ON "clinical"."telemedicine_sessions" ("tenant_id", "call_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."pacs_studies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "study_instance_uid" varchar(160) NOT NULL,
  "patient_id" varchar(128),
  "patient_name" varchar(200),
  "modality" varchar(32),
  "study_date" varchar(32),
  "accession_number" varchar(80),
  "study_description" text,
  "storage_uri" text,
  "metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pacs_studies_tenant_uid" ON "clinical"."pacs_studies" ("tenant_id", "study_instance_uid");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "core"."webhook_replay_ledger" (
  "replay_key" varchar(255) PRIMARY KEY NOT NULL,
  "provider" varchar(64) NOT NULL,
  "tenant_id" uuid REFERENCES "core"."tenants"("id") ON DELETE SET NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_webhook_replay_expires" ON "core"."webhook_replay_ledger" ("expires_at");
--> statement-breakpoint

DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'three_way_po_discrepancies',
    'rop_inventory_items',
    'facility_antibiograms',
    'sepsis_assessments',
    'patient_dose_logs',
    'telemedicine_sessions',
    'pacs_studies'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE "clinical".%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE "clinical".%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON "clinical".%I', 'p_clinical_' || t || '_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON "clinical".%I FOR ALL USING (core.is_super_admin() = true OR "tenant_id" = core.get_current_tenant_id()) WITH CHECK (core.is_super_admin() = true OR "tenant_id" = core.get_current_tenant_id())',
      'p_clinical_' || t || '_isolation', t
    );
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'docsearch_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "clinical".%I TO "docsearch_app"', t);
    END IF;
  END LOOP;

  ALTER TABLE "core"."webhook_replay_ledger" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "core"."webhook_replay_ledger" FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "p_core_webhook_replay_ledger_access" ON "core"."webhook_replay_ledger";
  CREATE POLICY "p_core_webhook_replay_ledger_access" ON "core"."webhook_replay_ledger"
    FOR ALL
    USING (core.is_super_admin() = true OR ("tenant_id" IS NOT NULL AND "tenant_id" = core.get_current_tenant_id()))
    WITH CHECK (core.is_super_admin() = true OR ("tenant_id" IS NOT NULL AND "tenant_id" = core.get_current_tenant_id()));
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'docsearch_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "core"."webhook_replay_ledger" TO "docsearch_app";
  END IF;
END $$;
