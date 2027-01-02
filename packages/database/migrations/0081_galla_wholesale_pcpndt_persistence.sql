-- ==============================================================================
-- Migration: 0081_galla_wholesale_pcpndt_persistence.sql
-- Description: Persists Pharmacy Galla shift handovers, Wholesale B2B customers
--              and sales orders (eliminating RAM Maps / localStorage reliance),
--              and statutory PC-PNDT Form F ultrasound register records with
--              strict PostgreSQL 18 ENABLE + FORCE ROW LEVEL SECURITY.
-- ==============================================================================

-- 1. Pharmacy Galla Shift Handovers & Cash Drawer Reconciliation
CREATE TABLE IF NOT EXISTS "clinical"."pharmacy_galla_handovers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE SET NULL,
  "handover_number" varchar(64) NOT NULL,
  "shift_type" varchar(24) NOT NULL DEFAULT 'FULL_DAY',
  "shift_label" varchar(120) NOT NULL DEFAULT 'Full Day Shift',
  "handover_date" varchar(16) NOT NULL,
  "outgoing_pharmacist_name" varchar(200) NOT NULL,
  "outgoing_pharmacist_reg_no" varchar(100),
  "incoming_pharmacist_name" varchar(200),
  "incoming_pharmacist_reg_no" varchar(100),
  "opening_drawer_float" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "cash_sales_inflow" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "upi_sales_inflow" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "card_sales_inflow" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "khata_sales_inflow" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "gross_shift_revenue" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "shift_invoice_count" integer NOT NULL DEFAULT 0,
  "petty_cash_outflow" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "petty_cash_remarks" text,
  "expected_drawer_cash" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "actual_counted_cash" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "denomination_breakup" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "discrepancy" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "discrepancy_status" varchar(24) NOT NULL DEFAULT 'BALANCED',
  "notes" text,
  "created_by" varchar(255),
  "handover_timestamp" timestamp with time zone NOT NULL DEFAULT now(),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pharmacy_galla_handover_num"
  ON "clinical"."pharmacy_galla_handovers" ("tenant_id", "handover_number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pharmacy_galla_tenant_date"
  ON "clinical"."pharmacy_galla_handovers" ("tenant_id", "handover_date");
--> statement-breakpoint

-- 2. Pharmacy Wholesale B2B Customers (replaces in-memory Map)
CREATE TABLE IF NOT EXISTS "clinical"."pharmacy_wholesale_customers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE SET NULL,
  "customer_code" varchar(64),
  "business_name" varchar(255) NOT NULL,
  "gstin" varchar(20),
  "state_code" varchar(4),
  "drug_license_20b" varchar(120),
  "drug_license_21b" varchar(120),
  "contact_person" varchar(200),
  "phone" varchar(40),
  "email" varchar(255),
  "address" text,
  "credit_limit" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "credit_days" integer NOT NULL DEFAULT 30,
  "current_balance" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "status" varchar(24) NOT NULL DEFAULT 'ACTIVE',
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pharm_ws_cust_tenant"
  ON "clinical"."pharmacy_wholesale_customers" ("tenant_id", "status");
--> statement-breakpoint

-- 3. Pharmacy Wholesale B2B Sales Orders (replaces in-memory Map)
CREATE TABLE IF NOT EXISTS "clinical"."pharmacy_wholesale_sales_orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE SET NULL,
  "customer_id" uuid NOT NULL REFERENCES "clinical"."pharmacy_wholesale_customers"("id") ON DELETE RESTRICT,
  "order_number" varchar(64) NOT NULL,
  "status" varchar(32) NOT NULL DEFAULT 'DRAFT',
  "items_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "allocations_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "subtotal" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "discount_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "cgst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "sgst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "igst_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "tax_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "grand_total" numeric(12, 2) NOT NULL DEFAULT '0.00',
  "is_interstate" boolean NOT NULL DEFAULT false,
  "transport_mode" varchar(64),
  "vehicle_number" varchar(64),
  "lr_number" varchar(64),
  "dispatched_at" timestamp with time zone,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pharm_ws_orders_num"
  ON "clinical"."pharmacy_wholesale_sales_orders" ("tenant_id", "order_number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pharm_ws_orders_tenant_status"
  ON "clinical"."pharmacy_wholesale_sales_orders" ("tenant_id", "status");
--> statement-breakpoint

-- 4. Statutory PC-PNDT Form F Records (Pre-Conception and Pre-Natal Diagnostic Techniques Act)
CREATE TABLE IF NOT EXISTS "clinical"."pcpndt_form_f_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "core"."tenants"("id") ON DELETE CASCADE,
  "branch_id" uuid REFERENCES "clinical"."operational_facilities"("id") ON DELETE SET NULL,
  "order_id" uuid REFERENCES "clinical"."radiology_orders"("id") ON DELETE SET NULL,
  "form_serial_number" varchar(80) NOT NULL,
  "report_month" varchar(7) NOT NULL,
  "facility_pcpndt_reg_number" varchar(100) NOT NULL,
  "patient_name" varchar(255) NOT NULL,
  "patient_age" integer NOT NULL,
  "husband_or_father_name" varchar(255) NOT NULL,
  "patient_address" text NOT NULL,
  "patient_phone" varchar(40),
  "children_living_male" integer NOT NULL DEFAULT 0,
  "children_living_female" integer NOT NULL DEFAULT 0,
  "lmp_date" varchar(16),
  "gestation_weeks" integer,
  "referring_doctor_name" varchar(255) NOT NULL,
  "referring_doctor_reg_no" varchar(100) NOT NULL,
  "referring_doctor_address" text,
  "sonologist_name" varchar(255) NOT NULL,
  "sonologist_reg_no" varchar(100) NOT NULL,
  "procedure_indications" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "procedure_type" varchar(120) NOT NULL DEFAULT 'ULTRASONOGRAPHY',
  "procedure_date" varchar(16) NOT NULL,
  "result_summary" text NOT NULL,
  "mtp_advised" boolean NOT NULL DEFAULT false,
  "patient_declaration_signed" boolean NOT NULL DEFAULT false,
  "doctor_declaration_signed" boolean NOT NULL DEFAULT false,
  "sex_determination_prohibited_ack" boolean NOT NULL DEFAULT false,
  "status" varchar(32) NOT NULL DEFAULT 'DRAFT',
  "created_by" varchar(255),
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_pcpndt_form_f_serial"
  ON "clinical"."pcpndt_form_f_records" ("tenant_id", "form_serial_number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_pcpndt_form_f_tenant_month"
  ON "clinical"."pcpndt_form_f_records" ("tenant_id", "report_month");
--> statement-breakpoint

-- 5. ENABLE + FORCE ROW LEVEL SECURITY on all new tables
DO $$
DECLARE
  t text;
  new_tables text[] := ARRAY[
    'pharmacy_galla_handovers',
    'pharmacy_wholesale_customers',
    'pharmacy_wholesale_sales_orders',
    'pcpndt_form_f_records'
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