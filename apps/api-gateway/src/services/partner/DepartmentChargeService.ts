import crypto from 'node:crypto';
import {
  getDatabase,
  billingCharges,
  billingChargeItems,
  billingInvoices,
  billingInvoiceItems,
  billingPayments,
  billingReceipts,
  billingAuditTraces,
  billingServiceCatalog,
  operationalPartners,
  operationalOrganizations,
  operationalFacilities,
  patients,
  patientEmergencyContacts,
  eq,
  and,
  desc,
  inArray
} from '@docsearch/database';
import type { SessionContext } from '@docsearch/auth';
import { AppError, ErrorCode, createLogger } from '@docsearch/shared-core';
import { priceResolutionEngine, type QuoteDomain } from './PriceResolutionEngine.js';

const logger = createLogger('department-charge-service');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DepartmentSourceDomain =
  | 'ICU'
  | 'PHARMACY'
  | 'LAB'
  | 'RADIOLOGY'
  | 'OT'
  | 'BLOOD_BANK'
  | 'EMERGENCY'
  | 'DIETARY'
  | 'IPD'
  | 'BED_CHARGES'
  | 'NURSING'
  | 'CLINICAL_CONSULTATION'
  | 'PROCEDURE'
  | 'REGISTRATION'
  | 'GENERAL';

export interface DepartmentChargeItemInput {
  description: string;
  serviceCode?: string | undefined;
  quantity?: number | undefined;
  unitPrice?: number | undefined;
  discountAmount?: number | undefined;
  taxAmount?: number | undefined;
  sourceReference?: string | undefined;
  orderingDoctorId?: string | undefined;
  departmentId?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export interface CaptureDepartmentChargeInput {
  tenantId: string;
  partnerId?: string | undefined;
  organizationId?: string | undefined;
  branchId?: string | undefined;
  patientId: string;
  encounterId?: string | null | undefined;
  consultationId?: string | null | undefined;
  admissionId?: string | null | undefined;
  sourceDomain: DepartmentSourceDomain;
  sourceEntityId?: string | undefined;
  capturedBy: string;
  notes?: string | undefined;
  items: DepartmentChargeItemInput[];
}

export interface GuardianCallLogInput {
  tenantId: string;
  patientId: string;
  contactName: string;
  contactPhone: string;
  callStatus: 'CALLED_INFORMED' | 'NO_ANSWER' | 'CALLBACK_REQUESTED' | 'PROMISED_TO_PAY' | 'WHATSAPP_SENT';
  pendingAmountSnapshot: number;
  promisedAmount?: number | undefined;
  promisedAt?: string | undefined;
  notes?: string | undefined;
}

export function normalizeDepartmentLabel(raw: string | null | undefined): string {
  const val = String(raw || 'GENERAL').toUpperCase().trim();
  if (val.includes('ICU') || val.includes('VENTILATOR') || val.includes('CRITICAL')) return 'ICU';
  if (val.includes('PHARM')) return 'PHARMACY';
  if (val.includes('LAB') || val.includes('PATH') || val.includes('INVESTIGATION')) return 'LAB';
  if (val.includes('RAD') || val.includes('IMAGING') || val.includes('XRAY') || val.includes('CT') || val.includes('MRI')) return 'RADIOLOGY';
  if (val.includes('SURG') || val === 'OT' || val.includes('OPERATION') || val.includes('THEATRE')) return 'OT';
  if (val.includes('BLOOD')) return 'BLOOD_BANK';
  if (val.includes('EMERG') || val === 'ED' || val === 'ER') return 'EMERGENCY';
  if (val.includes('DIET') || val.includes('MEAL') || val.includes('KITCHEN')) return 'DIETARY';
  if (val.includes('BED') || val.includes('ROOM') || val.includes('WARD')) return 'BED_CHARGES';
  if (val.includes('NURS')) return 'NURSING';
  if (val.includes('CONSULT') || val.includes('OPD') || val.includes('ROUND')) return 'CONSULTATION';
  if (val.includes('IPD')) return 'IPD';
  return val || 'GENERAL';
}

async function resolveHierarchyIds(
  tx: any,
  tenantId: string,
  hint?: { partnerId?: string | undefined; organizationId?: string | undefined; branchId?: string | undefined }
): Promise<{ partnerId: string; organizationId: string; branchId: string }> {
  let partnerId = hint?.partnerId && UUID_REGEX.test(hint.partnerId) ? hint.partnerId : '';
  let organizationId = hint?.organizationId && UUID_REGEX.test(hint.organizationId) ? hint.organizationId : '';
  let branchId = hint?.branchId && UUID_REGEX.test(hint.branchId) ? hint.branchId : '';

  if (!partnerId) {
    const [p] = await tx
      .select({ id: operationalPartners.id })
      .from(operationalPartners)
      .where(eq(operationalPartners.tenantId, tenantId))
      .limit(1);
    if (p?.id) partnerId = p.id;
  }
  if (!organizationId) {
    const [o] = await tx
      .select({ id: operationalOrganizations.id })
      .from(operationalOrganizations)
      .where(eq(operationalOrganizations.tenantId, tenantId))
      .limit(1);
    if (o?.id) organizationId = o.id;
  }
  if (!branchId) {
    const [f] = await tx
      .select({ id: operationalFacilities.id })
      .from(operationalFacilities)
      .where(eq(operationalFacilities.tenantId, tenantId))
      .limit(1);
    if (f?.id) branchId = f.id;
  }

  if (!partnerId || !organizationId || !branchId) {
    throw new AppError({
      code: ErrorCode.NOT_FOUND,
      statusCode: 404,
      message: 'Hospital operational hierarchy (partner/organization/branch) must be provisioned before posting charges.'
    });
  }

  return { partnerId, organizationId, branchId };
}

export class DepartmentChargeService {
  /**
   * Posts a department-level charge entry (status='CAPTURED') strictly awaiting central Cashier billing/collection.
   * Zero payment is collected or marked PAID by the department.
   */
  async captureDepartmentCharge(input: CaptureDepartmentChargeInput, dbClient: any = getDatabase()) {
    if (!UUID_REGEX.test(input.patientId)) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message: 'Valid patient UUID is required to post a department charge.'
      });
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message: 'At least one charge item is required.'
      });
    }

    const hierarchy = await resolveHierarchyIds(dbClient, input.tenantId, {
      partnerId: input.partnerId,
      organizationId: input.organizationId,
      branchId: input.branchId
    });

    // Idempotency: avoid duplicating exact same sourceEntityId + sourceDomain charge
    if (input.sourceEntityId) {
      const [existing] = await dbClient
        .select()
        .from(billingCharges)
        .where(
          and(
            eq(billingCharges.tenantId, input.tenantId),
            eq(billingCharges.sourceDomain, input.sourceDomain),
            eq(billingCharges.sourceEntityId, input.sourceEntityId)
          )
        )
        .limit(1);
      if (existing) {
        const existingItems = await dbClient
          .select()
          .from(billingChargeItems)
          .where(and(eq(billingChargeItems.tenantId, input.tenantId), eq(billingChargeItems.chargeId, existing.id)));
        return { charge: existing, items: existingItems, deduplicated: true };
      }
    }

    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    const preparedItems: Array<{
      description: string;
      serviceCatalogId: string | null;
      quantity: number;
      unitPrice: number;
      grossAmount: number;
      discountAmount: number;
      taxAmount: number;
      netAmount: number;
      sourceReference: string | null;
      orderingDoctorId: string | null;
      departmentId: string | null;
      metadata: Record<string, unknown>;
    }> = [];

    for (const raw of input.items) {
      const qty = Math.max(0.01, Number(raw.quantity ?? 1));
      let resolvedPrice = raw.unitPrice !== undefined && Number.isFinite(Number(raw.unitPrice)) ? Number(raw.unitPrice) : NaN;
      let catalogId: string | null = null;
      let pricePending = false;
      let taxAmount = Math.max(0, Math.round(Number(raw.taxAmount ?? 0) * 100) / 100);
      let priceResolutionTrace: Record<string, unknown> | null = null;

      if ((Number.isNaN(resolvedPrice) || resolvedPrice < 0) && raw.serviceCode) {
        try {
          const domainMap: Record<string, QuoteDomain> = {
            LAB: 'LAB',
            RADIOLOGY: 'RADIOLOGY',
            PHARMACY: 'PHARMACY',
            ICU: 'IPD_BED',
            BED_CHARGES: 'IPD_BED',
            CLINICAL_CONSULTATION: 'CONSULTATION',
            PROCEDURE: 'PROCEDURE'
          };
          const qDomain = domainMap[normalizeDepartmentLabel(input.sourceDomain)] || 'GENERAL';
          const quote = await priceResolutionEngine.resolveQuote(
            {
              tenantId: input.tenantId,
              branchId: hierarchy.branchId,
              domain: qDomain,
              serviceCode: raw.serviceCode,
              serviceName: raw.description,
              quantity: qty,
              isIcuRoom: normalizeDepartmentLabel(input.sourceDomain) === 'ICU'
            },
            dbClient
          );
          if (quote.priceResolved && quote.unitPrice !== null) {
            resolvedPrice = quote.unitPrice;
            if (raw.taxAmount === undefined && quote.tax) {
              taxAmount = quote.tax.totalTaxAmount;
            }
            priceResolutionTrace = {
              source: quote.resolutionSource,
              priceListId: quote.priceListId,
              termsVersionId: quote.termsVersionId,
              ruleApplied: quote.tax?.ruleApplied || null,
              hsnSacCode: quote.tax?.hsnSacCode || null,
              trace: quote.trace
            };
          }
          const [cat] = await dbClient
            .select({ id: billingServiceCatalog.id, basePrice: billingServiceCatalog.basePrice })
            .from(billingServiceCatalog)
            .where(and(eq(billingServiceCatalog.tenantId, input.tenantId), eq(billingServiceCatalog.serviceCode, raw.serviceCode)))
            .limit(1);
          if (cat) {
            catalogId = cat.id;
            if (Number.isNaN(resolvedPrice) || resolvedPrice < 0) {
              resolvedPrice = Number(cat.basePrice ?? 0);
            }
          }
        } catch (err) {
          logger.warn('priceResolutionEngine / catalog lookup failed', { error: String(err), serviceCode: raw.serviceCode });
        }
      }

      if (Number.isNaN(resolvedPrice) || resolvedPrice < 0) {
        // Honest fail-closed pricing: never fabricate fake rupee amounts!
        resolvedPrice = 0;
        pricePending = true;
      }

      const grossAmount = Math.round(qty * resolvedPrice * 100) / 100;
      const discountAmount = Math.max(0, Math.round(Number(raw.discountAmount ?? 0) * 100) / 100);
      const netAmount = Math.max(0, Math.round((grossAmount - discountAmount + taxAmount) * 100) / 100);

      subtotal += grossAmount;
      discountTotal += discountAmount;
      taxTotal += taxAmount;

      preparedItems.push({
        description: raw.description.trim().slice(0, 255),
        serviceCatalogId: catalogId,
        quantity: qty,
        unitPrice: resolvedPrice,
        grossAmount,
        discountAmount,
        taxAmount,
        netAmount,
        sourceReference: raw.sourceReference || raw.serviceCode || input.sourceEntityId || null,
        orderingDoctorId: raw.orderingDoctorId || null,
        departmentId: raw.departmentId || null,
        metadata: {
          ...(raw.metadata || {}),
          department: normalizeDepartmentLabel(input.sourceDomain),
          serviceCode: raw.serviceCode || null,
          pricePending,
          priceResolutionTrace,
          admissionId: input.admissionId || null,
          collectionMode: 'CASHIER_ONLY'
        }
      });
    }

    subtotal = Math.round(subtotal * 100) / 100;
    discountTotal = Math.round(discountTotal * 100) / 100;
    taxTotal = Math.round(taxTotal * 100) / 100;
    const grandTotal = Math.max(0, Math.round((subtotal - discountTotal + taxTotal) * 100) / 100);

    const now = new Date();
    const chargeId = crypto.randomUUID();
    const deptCode = normalizeDepartmentLabel(input.sourceDomain).slice(0, 4);
    const chargeNumber = `CHG-${deptCode}-${Date.now().toString(36).toUpperCase()}-${crypto.randomInt(100, 999)}`;

    const encounterId = input.encounterId && UUID_REGEX.test(input.encounterId) ? input.encounterId : null;
    const consultationId = input.consultationId && UUID_REGEX.test(input.consultationId) ? input.consultationId : null;

    const [createdCharge] = await dbClient
      .insert(billingCharges)
      .values({
        id: chargeId,
        tenantId: input.tenantId,
        partnerId: hierarchy.partnerId,
        organizationId: hierarchy.organizationId,
        branchId: hierarchy.branchId,
        patientId: input.patientId,
        encounterId,
        consultationId,
        sourceDomain: normalizeDepartmentLabel(input.sourceDomain),
        sourceEntityId: input.sourceEntityId || null,
        chargeNumber,
        status: 'CAPTURED',
        subtotal: subtotal.toFixed(2),
        discountTotal: discountTotal.toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        grandTotal: grandTotal.toFixed(2),
        capturedBy: input.capturedBy,
        capturedAt: now,
        metadata: {
          admissionId: input.admissionId || null,
          notes: input.notes || null,
          collectionMode: 'CASHIER_ONLY',
          pricePending: preparedItems.some((it) => Boolean(it.metadata['pricePending']))
        },
        createdAt: now,
        updatedAt: now
      } as unknown as typeof billingCharges.$inferInsert)
      .returning();

    const createdItems: any[] = [];
    for (const item of preparedItems) {
      const [inserted] = await dbClient
        .insert(billingChargeItems)
        .values({
          id: crypto.randomUUID(),
          tenantId: input.tenantId,
          chargeId,
          serviceCatalogId: item.serviceCatalogId,
          description: item.description,
          quantity: item.quantity.toFixed(2),
          unitPrice: item.unitPrice.toFixed(2),
          grossAmount: item.grossAmount.toFixed(2),
          discountAmount: item.discountAmount.toFixed(2),
          taxAmount: item.taxAmount.toFixed(2),
          netAmount: item.netAmount.toFixed(2),
          sourceReference: item.sourceReference,
          orderingDoctorId: item.orderingDoctorId,
          departmentId: item.departmentId,
          metadata: item.metadata,
          createdAt: now
        } as unknown as typeof billingChargeItems.$inferInsert)
        .returning();
      createdItems.push(inserted);
    }

    return { charge: createdCharge, items: createdItems, deduplicated: false };
  }

  /**
   * Builds the full authoritative patient billing ledger:
   * - Unbilled department charge entries (ICU, Pharmacy, Lab, OT, Radiology, Blood Bank, Ward, etc.)
   * - Issued/Partial/Paid invoices with line items
   * - Verified Cashier payments & receipts
   * - Department-wise summary totals
   * - Guardian contacts & Admin call logs
   */
  async getPatientConsolidatedLedger(tenantId: string, patientId: string, dbClient: any = getDatabase()) {
    if (!UUID_REGEX.test(patientId)) {
      throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid patientId UUID.' });
    }

    const [patient] = await dbClient
      .select({
        id: patients.id,
        firstName: patients.firstName,
        lastName: patients.lastName,
        mrn: patients.mrn,
        metadata: patients.metadata
      })
      .from(patients)
      .where(and(eq(patients.tenantId, tenantId), eq(patients.id, patientId)))
      .limit(1);

    if (!patient) {
      throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Patient not found in tenant scope.' });
    }

    const patMeta = (patient.metadata && typeof patient.metadata === 'object' ? patient.metadata : {}) as Record<string, unknown>;
    const contactsRows = await dbClient
      .select({
        id: patientEmergencyContacts.id,
        contactName: patientEmergencyContacts.contactName,
        relationship: patientEmergencyContacts.relationship,
        phoneNumber: patientEmergencyContacts.primaryPhone,
        isPrimary: patientEmergencyContacts.isPrimary
      })
      .from(patientEmergencyContacts)
      .where(and(eq(patientEmergencyContacts.tenantId, tenantId), eq(patientEmergencyContacts.patientId, patientId)))
      .orderBy(desc(patientEmergencyContacts.isPrimary));

    const guardianContacts = contactsRows.map((c: any) => ({
      id: c.id,
      name: c.contactName,
      relationship: c.relationship,
      phone: c.phoneNumber,
      isPrimary: String(c.isPrimary || '').toUpperCase() === 'TRUE'
    }));

    const primaryPhone = String(patMeta['phone'] || patMeta['phoneNumber'] || patMeta['mobileNumber'] || '').trim();
    if (guardianContacts.length === 0 && primaryPhone) {
      guardianContacts.push({
        id: 'primary-patient-phone',
        name: `${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient / Guardian',
        relationship: 'SELF',
        phone: primaryPhone,
        isPrimary: true
      });
    }

    // 1. Unbilled Department Charges (PENDING, CAPTURED, UNBILLED, OPEN)
    const chargeRows = await dbClient
      .select()
      .from(billingCharges)
      .where(
        and(
          eq(billingCharges.tenantId, tenantId),
          eq(billingCharges.patientId, patientId),
          inArray(billingCharges.status, ['PENDING', 'CAPTURED', 'UNBILLED', 'OPEN'])
        )
      )
      .orderBy(desc(billingCharges.capturedAt));

    const unbilledCharges: Array<{
      chargeId: string;
      chargeNumber: string;
      department: string;
      status: string;
      grandTotal: number;
      capturedBy: string;
      capturedAt: string;
      encounterId: string | null;
      admissionId: string | null;
      pricePending: boolean;
      items: Array<{
        id: string;
        description: string;
        serviceCode: string | null;
        quantity: number;
        unitPrice: number;
        grossAmount: number;
        discountAmount: number;
        taxAmount: number;
        netAmount: number;
        pricePending: boolean;
      }>;
    }> = [];

    if (chargeRows.length > 0) {
      const chargeIds = chargeRows.map((c: any) => c.id);
      const itemRows = await dbClient
        .select()
        .from(billingChargeItems)
        .where(and(eq(billingChargeItems.tenantId, tenantId), inArray(billingChargeItems.chargeId, chargeIds)));

      const itemsByCharge = new Map<string, any[]>();
      for (const it of itemRows) {
        const list = itemsByCharge.get(it.chargeId) || [];
        list.push(it);
        itemsByCharge.set(it.chargeId, list);
      }

      for (const c of chargeRows) {
        const cMeta = (c.metadata && typeof c.metadata === 'object' ? c.metadata : {}) as Record<string, unknown>;
        const rawItems = itemsByCharge.get(c.id) || [];
        unbilledCharges.push({
          chargeId: c.id,
          chargeNumber: c.chargeNumber,
          department: normalizeDepartmentLabel(c.sourceDomain),
          status: c.status,
          grandTotal: Number(c.grandTotal || 0),
          capturedBy: c.capturedBy,
          capturedAt: c.capturedAt ? new Date(c.capturedAt).toISOString() : new Date().toISOString(),
          encounterId: c.encounterId || null,
          admissionId: (cMeta['admissionId'] as string | null) || null,
          pricePending: Boolean(cMeta['pricePending']) || rawItems.some((it: any) => Boolean(it.metadata?.pricePending)),
          items: rawItems.map((it: any) => ({
            id: it.id,
            description: it.description,
            serviceCode: it.sourceReference || it.metadata?.serviceCode || null,
            quantity: Number(it.quantity || 1),
            unitPrice: Number(it.unitPrice || 0),
            grossAmount: Number(it.grossAmount || 0),
            discountAmount: Number(it.discountAmount || 0),
            taxAmount: Number(it.taxAmount || 0),
            netAmount: Number(it.netAmount || 0),
            pricePending: Boolean(it.metadata?.pricePending)
          }))
        });
      }
    }

    // 2. Invoices & Line Items (excluding VOIDED/CANCELLED from totals)
    const invoiceRows = await dbClient
      .select()
      .from(billingInvoices)
      .where(and(eq(billingInvoices.tenantId, tenantId), eq(billingInvoices.patientId, patientId)))
      .orderBy(desc(billingInvoices.createdAt));

    const invoices: Array<any> = [];
    if (invoiceRows.length > 0) {
      const invIds = invoiceRows.map((i: any) => i.id);
      const invItems = await dbClient
        .select()
        .from(billingInvoiceItems)
        .where(and(eq(billingInvoiceItems.tenantId, tenantId), inArray(billingInvoiceItems.invoiceId, invIds)));
      const itemsByInv = new Map<string, any[]>();
      for (const it of invItems) {
        const list = itemsByInv.get(it.invoiceId) || [];
        list.push(it);
        itemsByInv.set(it.invoiceId, list);
      }

      for (const inv of invoiceRows) {
        const rawItems = itemsByInv.get(inv.id) || [];
        invoices.push({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          status: inv.status,
          subtotal: Number(inv.subtotal || 0),
          discountTotal: Number(inv.discountTotal || 0),
          taxTotal: Number(inv.taxTotal || 0),
          totalAmount: Number(inv.totalAmount || 0),
          paidAmount: Number(inv.paidAmount || 0),
          dueAmount: Number(inv.dueAmount || 0),
          currency: inv.currency || 'INR',
          issuedAt: inv.issuedAt ? new Date(inv.issuedAt).toISOString() : new Date(inv.createdAt).toISOString(),
          items: rawItems.map((it: any) => ({
            id: it.id,
            serviceCode: it.serviceCode,
            description: it.description,
            department: normalizeDepartmentLabel(it.metadata?.category || it.metadata?.serviceCategory || it.serviceCode || inv.invoiceType),
            quantity: Number(it.quantity || 1),
            unitPrice: Number(it.unitPrice || 0),
            grossAmount: Number(it.grossAmount || 0),
            discountAmount: Number(it.discountAmount || 0),
            taxAmount: Number(it.taxAmount || 0),
            netAmount: Number(it.netAmount || 0)
          }))
        });
      }
    }

    // 3. Cashier Payments & Official Receipts
    const paymentRows = await dbClient
      .select()
      .from(billingPayments)
      .where(and(eq(billingPayments.tenantId, tenantId), eq(billingPayments.patientId, patientId)))
      .orderBy(desc(billingPayments.receivedAt));

    const receiptRows = await dbClient
      .select()
      .from(billingReceipts)
      .where(and(eq(billingReceipts.tenantId, tenantId), eq(billingReceipts.patientId, patientId)))
      .orderBy(desc(billingReceipts.issuedAt));

    const receiptByPayment = new Map<string, any>();
    for (const r of receiptRows) receiptByPayment.set(r.paymentId, r);

    const payments = paymentRows.map((p: any) => {
      const rcpt = receiptByPayment.get(p.id);
      return {
        id: p.id,
        invoiceId: p.invoiceId,
        paymentNumber: p.paymentNumber,
        receiptNumber: rcpt?.receiptNumber || null,
        amount: Number(p.amount || 0),
        paymentMethod: p.paymentMethod,
        referenceNumber: p.referenceNumber || null,
        status: p.status,
        receivedBy: p.receivedBy,
        receivedAt: p.receivedAt ? new Date(p.receivedAt).toISOString() : new Date(p.createdAt).toISOString()
      };
    });

    // 4. Department-wise Summary ("Kis chij ki kya bill hai")
    const deptMap = new Map<string, { department: string; unbilledAmount: number; invoicedAmount: number; itemCount: number }>();
    const addDept = (dept: string, unbilled: number, invoiced: number, count: number) => {
      const key = normalizeDepartmentLabel(dept);
      const cur = deptMap.get(key) || { department: key, unbilledAmount: 0, invoicedAmount: 0, itemCount: 0 };
      cur.unbilledAmount = Math.round((cur.unbilledAmount + unbilled) * 100) / 100;
      cur.invoicedAmount = Math.round((cur.invoicedAmount + invoiced) * 100) / 100;
      cur.itemCount += count;
      deptMap.set(key, cur);
    };

    for (const ch of unbilledCharges) {
      addDept(ch.department, ch.grandTotal, 0, Math.max(1, ch.items.length));
    }
    for (const inv of invoices) {
      if (inv.status === 'VOIDED' || inv.status === 'CANCELLED') continue;
      if (inv.items.length > 0) {
        for (const it of inv.items) {
          addDept(it.department, 0, it.netAmount, 1);
        }
      } else {
        addDept(inv.invoiceType, 0, inv.totalAmount, 1);
      }
    }

    const departmentSummary = Array.from(deptMap.values()).map((d) => ({
      ...d,
      totalAmount: Math.round((d.unbilledAmount + d.invoicedAmount) * 100) / 100
    })).sort((a, b) => b.totalAmount - a.totalAmount);

    // 5. Totals
    const unbilledTotal = Math.round(unbilledCharges.reduce((s, c) => s + c.grandTotal, 0) * 100) / 100;
    const activeInvoices = invoices.filter((i) => i.status !== 'VOIDED' && i.status !== 'CANCELLED');
    const invoicedTotal = Math.round(activeInvoices.reduce((s, i) => s + i.totalAmount, 0) * 100) / 100;
    const invoiceDueTotal = Math.round(activeInvoices.reduce((s, i) => s + i.dueAmount, 0) * 100) / 100;
    const totalPaid = Math.round(
      payments.filter((p: any) => p.status === 'SUCCESS').reduce((s: number, p: any) => s + p.amount, 0) * 100
    ) / 100;
    const grandTotal = Math.round((unbilledTotal + invoicedTotal) * 100) / 100;
    const balanceDue = Math.round((unbilledTotal + invoiceDueTotal) * 100) / 100;

    // 6. Admin Guardian Call Logs (immutable audit trail)
    const callTraceRows = await dbClient
      .select()
      .from(billingAuditTraces)
      .where(
        and(
          eq(billingAuditTraces.tenantId, tenantId),
          eq(billingAuditTraces.patientId, patientId),
          inArray(billingAuditTraces.operation, ['GUARDIAN_PAYMENT_CALL_LOGGED', 'GUARDIAN_PAYMENT_REMINDER_SENT'])
        )
      )
      .orderBy(desc(billingAuditTraces.timestamp))
      .limit(25);

    const guardianCallLogs = callTraceRows.map((row: any) => ({
      id: row.id,
      actorId: row.actorId,
      actorRole: row.actorRole,
      operation: row.operation,
      callStatus: row.metadata?.callStatus || 'CALLED_INFORMED',
      contactName: row.metadata?.contactName || null,
      contactPhone: row.metadata?.contactPhone || null,
      pendingAmountSnapshot: Number(row.metadata?.pendingAmountSnapshot || 0),
      promisedAmount: row.metadata?.promisedAmount !== undefined ? Number(row.metadata.promisedAmount) : null,
      promisedAt: row.metadata?.promisedAt || null,
      notes: row.reason,
      timestamp: row.timestamp ? new Date(row.timestamp).toISOString() : new Date().toISOString()
    }));

    return {
      patient: {
        id: patient.id,
        fullName: `${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient',
        mrn: patient.mrn || ''
      },
      guardianContacts,
      departmentSummary,
      unbilledCharges,
      invoices,
      payments,
      guardianCallLogs,
      totals: {
        unbilledTotal,
        invoicedTotal,
        grandTotal,
        totalPaid,
        invoiceDueTotal,
        balanceDue,
        hasPendingTariff: unbilledCharges.some((c) => c.pricePending),
        currency: 'INR'
      },
      updatedAt: new Date().toISOString()
    };
  }

  /**
   * Admin Pending Dues & Guardian Call Queue across all patients in the tenant.
   */
  async getAdminPendingDuesQueue(tenantId: string, dbClient: any = getDatabase()) {
    const rawUnbilledRows = await dbClient
      .select({
        patientId: billingCharges.patientId,
        sourceDomain: billingCharges.sourceDomain,
        grandTotal: billingCharges.grandTotal,
        metadata: billingCharges.metadata
      })
      .from(billingCharges)
      .where(
        and(
          eq(billingCharges.tenantId, tenantId),
          inArray(billingCharges.status, ['PENDING', 'CAPTURED', 'UNBILLED', 'OPEN'])
        )
      );

    const rawInvoiceRows = await dbClient
      .select({
        patientId: billingInvoices.patientId,
        status: billingInvoices.status,
        totalAmount: billingInvoices.totalAmount,
        paidAmount: billingInvoices.paidAmount,
        dueAmount: billingInvoices.dueAmount
      })
      .from(billingInvoices)
      .where(eq(billingInvoices.tenantId, tenantId));

    const byPatient = new Map<string, {
      patientId: string;
      unbilledTotal: number;
      invoicedTotal: number;
      totalPaid: number;
      invoiceDueTotal: number;
      balanceDue: number;
      pricePending: boolean;
      departmentTotals: Record<string, number>;
      openChargeCount: number;
      invoiceCount: number;
    }>();

    const ensure = (pid: string) => {
      let cur = byPatient.get(pid);
      if (!cur) {
        cur = {
          patientId: pid,
          unbilledTotal: 0,
          invoicedTotal: 0,
          totalPaid: 0,
          invoiceDueTotal: 0,
          balanceDue: 0,
          pricePending: false,
          departmentTotals: {},
          openChargeCount: 0,
          invoiceCount: 0
        };
        byPatient.set(pid, cur);
      }
      return cur;
    };

    for (const r of rawUnbilledRows) {
      const pid = String(r.patientId);
      const cur = ensure(pid);
      const dept = normalizeDepartmentLabel(r.sourceDomain);
      const amt = Number(r.grandTotal || 0);
      cur.unbilledTotal = Math.round((cur.unbilledTotal + amt) * 100) / 100;
      cur.departmentTotals[dept] = Math.round(((cur.departmentTotals[dept] || 0) + amt) * 100) / 100;
      cur.openChargeCount += 1;
      const meta = (r.metadata && typeof r.metadata === 'object' ? r.metadata : {}) as Record<string, unknown>;
      if (meta['pricePending']) cur.pricePending = true;
    }

    for (const r of rawInvoiceRows) {
      const st = String(r.status || '').toUpperCase();
      if (st === 'VOIDED' || st === 'CANCELLED') continue;
      const pid = String(r.patientId);
      const cur = ensure(pid);
      cur.invoicedTotal = Math.round((cur.invoicedTotal + Number(r.totalAmount || 0)) * 100) / 100;
      cur.totalPaid = Math.round((cur.totalPaid + Number(r.paidAmount || 0)) * 100) / 100;
      cur.invoiceDueTotal = Math.round((cur.invoiceDueTotal + Number(r.dueAmount || 0)) * 100) / 100;
      cur.invoiceCount += 1;
    }

    const pendingPatientIds = Array.from(byPatient.values())
      .map((p) => {
        p.balanceDue = Math.round((p.unbilledTotal + p.invoiceDueTotal) * 100) / 100;
        return p;
      })
      .filter((p) => p.balanceDue > 0 || p.openChargeCount > 0)
      .sort((a, b) => b.balanceDue - a.balanceDue);

    if (pendingPatientIds.length === 0) {
      return [];
    }

    const ids = pendingPatientIds.map((p) => p.patientId);
    const patRows = await dbClient
      .select({
        id: patients.id,
        firstName: patients.firstName,
        lastName: patients.lastName,
        mrn: patients.mrn,
        metadata: patients.metadata
      })
      .from(patients)
      .where(and(eq(patients.tenantId, tenantId), inArray(patients.id, ids)));
    const patMap = new Map<string, any>(patRows.map((p: any) => [p.id, p]));

    const contactRows = await dbClient
      .select({
        patientId: patientEmergencyContacts.patientId,
        contactName: patientEmergencyContacts.contactName,
        relationship: patientEmergencyContacts.relationship,
        phoneNumber: patientEmergencyContacts.primaryPhone,
        isPrimary: patientEmergencyContacts.isPrimary
      })
      .from(patientEmergencyContacts)
      .where(and(eq(patientEmergencyContacts.tenantId, tenantId), inArray(patientEmergencyContacts.patientId, ids)))
      .orderBy(desc(patientEmergencyContacts.isPrimary));

    const contactMap = new Map<string, any>();
    for (const c of contactRows) {
      if (!contactMap.has(c.patientId)) contactMap.set(c.patientId, c);
    }

    const lastCallRows = await dbClient
      .select({
        patientId: billingAuditTraces.patientId,
        timestamp: billingAuditTraces.timestamp,
        reason: billingAuditTraces.reason,
        metadata: billingAuditTraces.metadata,
        actorId: billingAuditTraces.actorId
      })
      .from(billingAuditTraces)
      .where(
        and(
          eq(billingAuditTraces.tenantId, tenantId),
          inArray(billingAuditTraces.patientId, ids),
          inArray(billingAuditTraces.operation, ['GUARDIAN_PAYMENT_CALL_LOGGED', 'GUARDIAN_PAYMENT_REMINDER_SENT'])
        )
      )
      .orderBy(desc(billingAuditTraces.timestamp));

    const lastCallMap = new Map<string, any>();
    for (const l of lastCallRows) {
      if (l.patientId && !lastCallMap.has(l.patientId)) lastCallMap.set(l.patientId, l);
    }

    return pendingPatientIds.map((entry) => {
      const p = patMap.get(entry.patientId);
      const meta = (p?.metadata && typeof p.metadata === 'object' ? p.metadata : {}) as Record<string, unknown>;
      const contact = contactMap.get(entry.patientId);
      const lastCall = lastCallMap.get(entry.patientId);

      const fallbackPhone = String(meta['phone'] || meta['phoneNumber'] || meta['mobileNumber'] || '').trim() || null;
      return {
        ...entry,
        patientName: p ? `${p.firstName || ''} ${p.lastName || ''}`.trim() : 'Unknown Patient',
        mrn: p?.mrn || null,
        guardianName: contact?.contactName || null,
        guardianRelationship: contact?.relationship || (fallbackPhone ? 'SELF' : null),
        guardianPhone: contact?.phoneNumber || fallbackPhone,
        lastCall: lastCall
          ? {
              callStatus: lastCall.metadata?.callStatus || 'CALLED_INFORMED',
              timestamp: lastCall.timestamp ? new Date(lastCall.timestamp).toISOString() : null,
              notes: lastCall.reason,
              actorId: lastCall.actorId
            }
          : null
      };
    });
  }

  /**
   * Records Admin's guardian payment call / WhatsApp notification immutably in clinical.billing_audit_traces.
   */
  async logGuardianPaymentCall(input: GuardianCallLogInput, session: SessionContext, dbClient: any = getDatabase()) {
    if (!UUID_REGEX.test(input.patientId)) {
      throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid patientId UUID.' });
    }
    const [pat] = await dbClient
      .select({ id: patients.id, branchId: patients.branchId })
      .from(patients)
      .where(and(eq(patients.tenantId, input.tenantId), eq(patients.id, input.patientId)))
      .limit(1);

    if (!pat) {
      throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'Patient not found in tenant scope.' });
    }

    const hierarchy = await resolveHierarchyIds(dbClient, input.tenantId, {
      branchId: pat.branchId || session.branchId
    });

    const operation = input.callStatus === 'WHATSAPP_SENT' ? 'GUARDIAN_PAYMENT_REMINDER_SENT' : 'GUARDIAN_PAYMENT_CALL_LOGGED';
    const traceId = `trace_grd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const [created] = await dbClient
      .insert(billingAuditTraces)
      .values({
        id: crypto.randomUUID(),
        tenantId: input.tenantId,
        partnerId: hierarchy.partnerId,
        organizationId: hierarchy.organizationId,
        branchId: hierarchy.branchId,
        traceId,
        correlationId: input.patientId,
        actorId: session.userId || 'ADMIN',
        actorRole: String(session.roles?.[0] || 'HOSPITAL_ADMIN'),
        operation,
        entityType: 'PATIENT_GUARDIAN_CALL',
        entityId: input.patientId,
        patientId: input.patientId,
        financialImpact: '0.00',
        reason: input.notes?.trim() || `Guardian payment status: ${input.callStatus}`,
        operationStatus: 'SUCCESS',
        metadata: {
          contactName: input.contactName.trim(),
          contactPhone: input.contactPhone.trim(),
          callStatus: input.callStatus,
          pendingAmountSnapshot: Number(input.pendingAmountSnapshot || 0),
          promisedAmount: input.promisedAmount !== undefined ? Number(input.promisedAmount) : null,
          promisedAt: input.promisedAt || null
        }
      } as unknown as typeof billingAuditTraces.$inferInsert)
      .returning();

    return {
      id: created.id,
      traceId: created.traceId,
      patientId: input.patientId,
      callStatus: input.callStatus,
      contactName: input.contactName.trim(),
      contactPhone: input.contactPhone.trim(),
      pendingAmountSnapshot: Number(input.pendingAmountSnapshot || 0),
      promisedAmount: input.promisedAmount ?? null,
      promisedAt: input.promisedAt || null,
      notes: created.reason,
      timestamp: created.timestamp ? new Date(created.timestamp).toISOString() : new Date().toISOString()
    };
  }
}

export const departmentChargeService = new DepartmentChargeService();
