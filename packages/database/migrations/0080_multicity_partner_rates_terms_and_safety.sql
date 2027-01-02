-- ==============================================================================
-- Migration: 0080_multicity_partner_rates_terms_and_safety.sql
-- Description: Multi-city/multi-branch unique partner rate cards, GST/tax anchors,
--              versioned Terms & Conditions engine with immutable acceptance audit
--              trail, radiology/pathology safety & schema drift fixes, and RLS
--              hardening across partner rate/T&C tables.
-- ==============================================================================

-- 1. Geo / Tax / Accreditation anchors on clinical.operational_facilities
ALTER TABLE "clinical"."operational_facilities"
  ADD COLUMN IF NOT EXISTS "gstin" varchar(20),
  ADD COLUMN IF NOT EXISTS "state_code" varchar(4),
  ADD COLUMN IF NOT EXISTS "city_tier" varchar(24),
  ADD COLUMN IF NOT EXISTS "default_currency" varchar(10) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "default_price_list_id" uuid,
  ADD COLUMN IF NOT EXISTS "nabl_accredited" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "nabl_cert_number" varchar(80),
  ADD COLUMN IF NOT EXISTS "drug_license_20b" varchar(100),
  ADD COLUMN IF NOT EXISTS "drug_license_21b" varchar(100),
  ADD COLUMN IF NOT EXISTS "aerb_license_number" varchar(100),
  ADD COLUMN IF NOT EXISTS "pcpndt_reg_number" varchar(100),
  ADD COLUMN IF NOT EXISTS "offers_ultrasound" boolean NOT NULL DEFAULT false;
--> statement-breakpoint

-- 2. Pricing & GST extensions on clinical.billing_service_catalog
ALTER TABLE "clinical"."billing_service_catalog"
  ADD COLUMN IF NOT EXISTS "hsn_sac_code" varchar(32),
  ADD COLUMN IF NOT EXISTS "is_cosmetic" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gst_rate_override" numeric(5, 2);
--> statement-breakpoint

-- 3. Multi-city / payer / inheritance columns on clinical.billing_price_lists
ALTER TABLE "clinical"."billing_price_lists"
  ADD COLUMN IF NOT EXISTS "payer_category" varchar(50) NOT NULL DEFAULT 'SELF_PAY',
  ADD COLUMN IF NOT EXISTS "payer_client_id" uuid,
  ADD COLUMN IF NOT EXISTS "city_code" varchar(40),
  ADD COLUMN IF NOT EXISTS "state_code" varchar(4),
  ADD COLUMN IF NOT EXISTS "priority" integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS "multiplier_pct" numeric(6, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "parent_price_list_id" uuid,
  ADD COLUMN IF NOT EXISTS "is_default" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "approved_by" varchar(255),
  ADD COLUMN IF NOT EXISTS "approved_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "clinical"."billing_price_lists"
  ALTER COLUMN "currency" SET DEFAULT 'INR';
--> statement-breakpoint

-- 4. Branch & surcharge columns on clinical.billing_price_list_items
ALTER TABLE "clinical"."billing_price_list_items"
  ADD COLUMN IF NOT EXISTS "branch_id" uuid,
  ADD COLUMN IF NOT EXISTS "emergency_surcharge_pct" numeric(5, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "night_surcharge_pct" numeric(5, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "discount_cap_pct" numeric(5, 2),
  ADD COLUMN IF NOT EXISTS "copay_pct" numeric(5, 2);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_price_items_branch" ON "clinical"."billing_price_list_items" ("tenant_id", "branch_id");
--> statement-breakpoint

-- 5. Visit-type fees & INR default on clinical.consultation_fee_matrices
ALTER TABLE "clinical"."consultation_fee_matrices"
  ADD COLUMN IF NOT EXISTS "follow_up_fee_amount" numeric(10, 2),
  ADD COLUMN IF NOT EXISTS "emergency_fee_amount" numeric(10, 2),
  ADD COLUMN IF NOT EXISTS "teleconsult_fee_amount" numeric(10, 2),
  ADD COLUMN IF NOT EXISTS "emergency_surge_multiplier" numeric(4, 2) NOT NULL DEFAULT '1.00';
--> statement-breakpoint
ALTER TABLE "clinical"."consultation_fee_matrices"
  ALTER COLUMN "currency" SET DEFAULT 'INR';
--> statement-breakpoint

-- 6. Pathology catalog pricing & NABL scope flag + specimen schema drift fixes
ALTER TABLE "clinical"."investigation_catalog"
  ADD COLUMN IF NOT EXISTS "base_price" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "is_nabl_scope" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "hsn_sac_code" varchar(32) DEFAULT '999316';
--> statement-breakpoint
ALTER TABLE "clinical"."investigation_specimens"
  ADD COLUMN IF NOT EXISTS "workstation_id" varchar(128),
  ADD COLUMN IF NOT EXISTS "quality_remarks" text,
  ADD COLUMN IF NOT EXISTS "analyzer_id" varchar(128),
  ADD COLUMN IF NOT EXISTS "metadata" jsonb DEFAULT '{}'::jsonb;
--> statement-breakpoint

-- 7. Pharmacy pricing, GST/HSN, DPCO ceiling & cold-chain columns
ALTER TABLE "clinical"."medication_catalog"
  ADD COLUMN IF NOT EXISTS "mrp" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "hsn_code" varchar(32) DEFAULT '3004',
  ADD COLUMN IF NOT EXISTS "gst_rate" numeric(5, 2),
  ADD COLUMN IF NOT EXISTS "dpco_ceiling_price" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "is_cold_chain" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "schedule_type" varchar(24) NOT NULL DEFAULT 'SCHEDULE_H';
--> statement-breakpoint
ALTER TABLE "clinical"."pharmacy_batches"
  ADD COLUMN IF NOT EXISTS "mrp" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "ptr" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "pts" numeric(12, 2),
  ADD COLUMN IF NOT EXISTS "gst_rate" numeric(5, 2),
  ADD COLUMN IF NOT EXISTS "hsn_code" varchar(32);
--> statement-breakpoint

-- 8. Radiology fail-closed safety defaults & branch-scoped procedure uniqueness
ALTER TABLE "clinical"."radiology_preparation_records"
  ALTER COLUMN "mri_metal_screening_cleared" SET DEFAULT false,
  ALTER COLUMN "pregnancy_status_confirmed_negative" SET DEFAULT false,
  ALTER COLUMN "renal_egfr_adequate" SET DEFAULT false,
  ALTER COLUMN "informed_consent_signed" SET DEFAULT false,
  ALTER COLUMN "is_ready_for_scan" SET DEFAULT false;
--> statement-breakpoint
ALTER TABLE "clinical"."radiology_procedure_catalog"
  ADD COLUMN IF NOT EXISTS "hsn_sac_code" varchar(32) DEFAULT '999315',
  ADD COLUMN IF NOT EXISTS "contrast_addon_amount" numeric(10, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "stat_surcharge_amount" numeric(10, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "film_hardcopy_amount" numeric(10, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "tat_routine_hours" integer NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS "tat_stat_hours" integer NOT NULL DEFAULT 2;
--> statement-breakpoint
DROP INDEX IF EXISTS "clinical"."idx_rpc_code";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_rpc_tenant_branch_code"
  ON "clinical"."radiology_procedure_catalog" ("tenant_id", "branch_id", "procedure_code");
--> statement-breakpoint

-- 9. Place-of-supply & policy snapshot columns on billing_invoices / billing_invoice_items
ALTER TABLE "clinical"."billing_invoices"
  ADD COLUMN IF NOT EXISTS "supplier_gstin" varchar(20),
  ADD COLUMN IF NOT EXISTS "supplier_state_code" varchar(4),
  ADD COLUMN IF NOT EXISTS "buyer_gstin" varchar(20),
  ADD COLUMN IF NOT EXISTS "place_of_supply_state_code" varchar(4),
  ADD COLUMN IF NOT EXISTS "is_interstate" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "cgst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "sgst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "igst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "price_list_id" uuid,
  ADD COLUMN IF NOT EXISTS "terms_version_id" uuid;
--> statement-breakpoint
ALTER TABLE "clinical"."billing_invoices"
  ALTER COLUMN "currency" SET DEFAULT 'INR';
--> statement-breakpoint
ALTER TABLE "clinical"."billing_invoice_items"
  ADD COLUMN IF NOT EXISTS "hsn_sac_code" varchar(32),
  ADD COLUMN IF NOT EXISTS "cgst_amount" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "sgst_amount" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "igst_amount" numeric(12, 2) NOT NULL DEFAULT '0.00',
  ADD COLUMN IF NOT EXISTS "price_resolution_trace" jsonb DEFAULT '{}'::jsonb;
--> statement-breakpoint

-- 10. Versioned Partner & Branch Terms & Conditions Engine tables
CREATE TABLE IF NOT EXISTS "clinical"."partner_terms_policies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE CASCADE,
  "policy_scope" varchar(40) NOT NULL DEFAULT 'GLOBAL',
  "title" varchar(255) NOT NULL,
  "active_version_id" uuid,
  "status" varchar(32) NOT NULL DEFAULT 'ACTIVE',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_partner_terms_policies_scope"
  ON "clinical"."partner_terms_policies" ("tenant_id", COALESCE("branch_id", '00000000-0000-0000-0000-000000000000'::uuid), "policy_scope");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_partner_terms_policies_tenant"
  ON "clinical"."partner_terms_policies" ("tenant_id", "policy_scope");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."partner_terms_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "policy_id" uuid NOT NULL REFERENCES "clinical"."partner_terms_policies"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE CASCADE,
  "version_number" integer NOT NULL,
  "status" varchar(32) NOT NULL DEFAULT 'DRAFT',
  "effective_from" timestamp with time zone NOT NULL DEFAULT now(),
  "effective_to" timestamp with time zone,
  "content_markdown" text NOT NULL,
  "content_sha256" varchar(64) NOT NULL,
  "rules_json" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "published_by" varchar(255),
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_partner_terms_versions_num"
  ON "clinical"."partner_terms_versions" ("policy_id", "version_number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_partner_terms_versions_tenant"
  ON "clinical"."partner_terms_versions" ("tenant_id", "status");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "clinical"."terms_acceptance_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE SET NULL,
  "patient_id" uuid,
  "reference_type" varchar(40) NOT NULL,
  "reference_id" varchar(128) NOT NULL,
  "terms_version_id" uuid NOT NULL REFERENCES "clinical"."partner_terms_versions"("id") ON DELETE RESTRICT,
  "content_sha256" varchar(64) NOT NULL,
  "accepted_at" timestamp with time zone NOT NULL DEFAULT now(),
  "ip_address" varchar(64),
  "user_agent" text,
  "channel" varchar(32) NOT NULL DEFAULT 'PORTAL'
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_terms_accept_tenant_ref"
  ON "clinical"."terms_acceptance_records" ("tenant_id", "reference_type", "reference_id");
--> statement-breakpoint

-- 11. ENABLE + FORCE ROW LEVEL SECURITY on all new tables
DO $$
DECLARE
  t text;
  new_tables text[] := ARRAY[
    'partner_terms_policies',
    'partner_terms_versions',
    'terms_acceptance_records'
  ];
BEGIN
  FOREACH t IN ARRAY new_tables LOOP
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
END $$;
--> statement-breakpoint
