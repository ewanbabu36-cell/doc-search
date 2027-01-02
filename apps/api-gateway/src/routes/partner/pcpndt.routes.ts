import type { FastifyPluginAsync } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  getDatabase,
  withSecurityContext,
  pcpndtFormFRecords,
  operationalFacilities,
  eq,
  and,
  desc
} from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import { authenticate, requireRoles } from '../../plugins/auth-guard.js';
import { requireModuleCommercialAccess } from '../../plugins/commercial-guard.js';
import {
  generatePcpndtFormFPdf,
  generatePcpndtMonthlyRegisterPdf
} from '../../services/partner/PcpndtFormFPdfGenerator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PCPNDT_ROLES = [
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'HOSPITAL_ADMIN',
  'HOSPITAL_DIRECTOR',
  'PARTNER_ADMIN',
  'CHIEF_MEDICAL_OFFICER',
  'RADIOLOGIST',
  'HOD_RADIOLOGIST',
  'CONSULTANT_RADIOLOGIST',
  'RADIOLOGY_HOD',
  'RADIOLOGY_SUPERVISOR',
  'DOCTOR'
] as const;

const CreateFormFSchema = z.object({
  branchId: z.string().uuid().nullable().optional(),
  orderId: z.string().uuid().nullable().optional(),
  facilityPcpndtRegNumber: z.string().trim().min(3).max(100),
  patientName: z.string().trim().min(2).max(255),
  patientAge: z.coerce.number().int().min(12).max(70),
  husbandOrFatherName: z.string().trim().min(2).max(255),
  patientAddress: z.string().trim().min(5).max(1000),
  patientPhone: z.string().trim().max(40).nullable().optional(),
  childrenLivingMale: z.coerce.number().int().min(0).max(20).optional().default(0),
  childrenLivingFemale: z.coerce.number().int().min(0).max(20).optional().default(0),
  lmpDate: z.string().trim().max(16).nullable().optional(),
  gestationWeeks: z.coerce.number().int().min(1).max(45).nullable().optional(),
  referringDoctorName: z.string().trim().min(2).max(255),
  referringDoctorRegNo: z.string().trim().min(2).max(100),
  referringDoctorAddress: z.string().trim().max(500).nullable().optional(),
  sonologistName: z.string().trim().min(2).max(255),
  sonologistRegNo: z.string().trim().min(2).max(100),
  procedureIndications: z.array(z.string().trim().min(1)).min(1),
  procedureType: z.string().trim().min(2).max(120).optional().default('ULTRASONOGRAPHY'),
  procedureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD procedureDate'),
  resultSummary: z.string().trim().min(3).max(2000),
  mtpAdvised: z.boolean().optional().default(false),
  patientDeclarationSigned: z.boolean().optional().default(false),
  doctorDeclarationSigned: z.boolean().optional().default(false),
  sexDeterminationProhibitedAck: z.boolean().optional().default(false),
  finalize: z.boolean().optional().default(false)
});

export const pcpndtRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireModuleCommercialAccess('RADIOLOGY_PACS'));
  fastify.addHook('preHandler', requireRoles(...PCPNDT_ROLES));

  fastify.get('/api/v1/partner/radiology/pcpndt/form-f', async (request) => {
    const query = (request.query || {}) as { month?: string; branchId?: string };
    const rows = await withSecurityContext(getDatabase(), request.session, async (tx) => {
      const conds: any[] = [eq(pcpndtFormFRecords.tenantId, request.session.tenantId)];
      if (query.month && /^\d{4}-\d{2}$/.test(query.month)) {
        conds.push(eq(pcpndtFormFRecords.reportMonth, query.month));
      }
      if (query.branchId && UUID_REGEX.test(query.branchId)) {
        conds.push(eq(pcpndtFormFRecords.branchId, query.branchId));
      }
      return tx
        .select()
        .from(pcpndtFormFRecords)
        .where(and(...conds))
        .orderBy(desc(pcpndtFormFRecords.createdAt));
    });
    return { success: true, data: rows };
  });

  fastify.post('/api/v1/partner/radiology/pcpndt/form-f', async (request, reply) => {
    const parsed = CreateFormFSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      });
    }
    const d = parsed.data;
    if (
      d.finalize &&
      (!d.patientDeclarationSigned || !d.doctorDeclarationSigned || !d.sexDeterminationProhibitedAck)
    ) {
      throw new AppError({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
        message:
          'Cannot finalize PC-PNDT Form F: patientDeclarationSigned, doctorDeclarationSigned, and sexDeterminationProhibitedAck must all be true.'
      });
    }

    const reportMonth = d.procedureDate.slice(0, 7);
    const serial = `FORMF-${reportMonth.replace('-', '')}-${crypto.randomInt(10000, 99999)}`;

    const created = await withSecurityContext(getDatabase(), request.session, async (tx) => {
      const [row] = await tx
        .insert(pcpndtFormFRecords)
        .values({
          id: crypto.randomUUID(),
          tenantId: request.session.tenantId,
          branchId: d.branchId ?? request.session.branchId ?? null,
          orderId: d.orderId ?? null,
          formSerialNumber: serial,
          reportMonth,
          facilityPcpndtRegNumber: d.facilityPcpndtRegNumber,
          patientName: d.patientName,
          patientAge: d.patientAge,
          husbandOrFatherName: d.husbandOrFatherName,
          patientAddress: d.patientAddress,
          patientPhone: d.patientPhone ?? null,
          childrenLivingMale: d.childrenLivingMale,
          childrenLivingFemale: d.childrenLivingFemale,
          lmpDate: d.lmpDate ?? null,
          gestationWeeks: d.gestationWeeks ?? null,
          referringDoctorName: d.referringDoctorName,
          referringDoctorRegNo: d.referringDoctorRegNo,
          referringDoctorAddress: d.referringDoctorAddress ?? null,
          sonologistName: d.sonologistName,
          sonologistRegNo: d.sonologistRegNo,
          procedureIndications: d.procedureIndications,
          procedureType: d.procedureType,
          procedureDate: d.procedureDate,
          resultSummary: d.resultSummary,
          mtpAdvised: d.mtpAdvised,
          patientDeclarationSigned: d.patientDeclarationSigned,
          doctorDeclarationSigned: d.doctorDeclarationSigned,
          sexDeterminationProhibitedAck: d.sexDeterminationProhibitedAck,
          status: d.finalize ? 'FINALIZED' : 'DRAFT',
          createdBy: request.session.userId
        } as any)
        .returning();
      return row;
    });

    return reply.status(201).send({ success: true, data: created });
  });

  fastify.get('/api/v1/partner/radiology/pcpndt/form-f/:id/pdf', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!UUID_REGEX.test(id)) {
      throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'Invalid Form F UUID.' });
    }
    const { rec, facilityName } = await withSecurityContext(getDatabase(), request.session, async (tx) => {
      const [row] = await tx
        .select()
        .from(pcpndtFormFRecords)
        .where(and(eq(pcpndtFormFRecords.tenantId, request.session.tenantId), eq(pcpndtFormFRecords.id, id)))
        .limit(1);
      if (!row) {
        throw new AppError({ code: ErrorCode.NOT_FOUND, statusCode: 404, message: 'PC-PNDT Form F record not found.' });
      }
      let facName: string | undefined;
      if (row.branchId) {
        const [fac] = await tx
          .select({ facilityName: operationalFacilities.facilityName })
          .from(operationalFacilities)
          .where(and(eq(operationalFacilities.tenantId, request.session.tenantId), eq(operationalFacilities.id, row.branchId)))
          .limit(1);
        facName = fac?.facilityName;
      }
      return { rec: row, facilityName: facName };
    });

    const pdf = generatePcpndtFormFPdf({
      formSerialNumber: rec.formSerialNumber,
      reportMonth: rec.reportMonth,
      facilityName,
      facilityPcpndtRegNumber: rec.facilityPcpndtRegNumber,
      patientName: rec.patientName,
      patientAge: rec.patientAge,
      husbandOrFatherName: rec.husbandOrFatherName,
      patientAddress: rec.patientAddress,
      patientPhone: rec.patientPhone,
      childrenLivingMale: rec.childrenLivingMale,
      childrenLivingFemale: rec.childrenLivingFemale,
      lmpDate: rec.lmpDate,
      gestationWeeks: rec.gestationWeeks,
      referringDoctorName: rec.referringDoctorName,
      referringDoctorRegNo: rec.referringDoctorRegNo,
      sonologistName: rec.sonologistName,
      sonologistRegNo: rec.sonologistRegNo,
      procedureIndications: Array.isArray(rec.procedureIndications) ? (rec.procedureIndications as string[]) : [],
      procedureType: rec.procedureType,
      procedureDate: rec.procedureDate,
      resultSummary: rec.resultSummary,
      mtpAdvised: rec.mtpAdvised,
      patientDeclarationSigned: rec.patientDeclarationSigned,
      doctorDeclarationSigned: rec.doctorDeclarationSigned,
      sexDeterminationProhibitedAck: rec.sexDeterminationProhibitedAck,
      status: rec.status
    });

    return reply
      .type('application/pdf')
      .header('Content-Disposition', `inline; filename="PCPNDT-${rec.formSerialNumber}.pdf"`)
      .send(pdf);
  });

  fastify.get('/api/v1/partner/radiology/pcpndt/monthly-register/pdf', async (request, reply) => {
    const query = (request.query || {}) as { month?: string; branchId?: string };
    const month = String(query.month || new Date().toISOString().slice(0, 7));
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new AppError({ code: ErrorCode.VALIDATION_ERROR, statusCode: 400, message: 'month query param must be YYYY-MM.' });
    }

    const { rows, fac } = await withSecurityContext(getDatabase(), request.session, async (tx) => {
      const conds: any[] = [
        eq(pcpndtFormFRecords.tenantId, request.session.tenantId),
        eq(pcpndtFormFRecords.reportMonth, month)
      ];
      if (query.branchId && UUID_REGEX.test(query.branchId)) {
        conds.push(eq(pcpndtFormFRecords.branchId, query.branchId));
      }
      const list = await tx
        .select()
        .from(pcpndtFormFRecords)
        .where(and(...conds))
        .orderBy(desc(pcpndtFormFRecords.procedureDate));

      const targetBranch = query.branchId || request.session.branchId || null;
      const [facility] = targetBranch
        ? await tx
            .select({ facilityName: operationalFacilities.facilityName, pcpndtRegNumber: operationalFacilities.pcpndtRegNumber })
            .from(operationalFacilities)
            .where(and(eq(operationalFacilities.tenantId, request.session.tenantId), eq(operationalFacilities.id, targetBranch)))
            .limit(1)
        : await tx
            .select({ facilityName: operationalFacilities.facilityName, pcpndtRegNumber: operationalFacilities.pcpndtRegNumber })
            .from(operationalFacilities)
            .where(eq(operationalFacilities.tenantId, request.session.tenantId))
            .limit(1);
      return { rows: list, fac: facility || null };
    });

    const pdf = generatePcpndtMonthlyRegisterPdf({
      reportMonth: month,
      facilityName: fac?.facilityName,
      facilityPcpndtRegNumber: fac?.pcpndtRegNumber,
      records: rows.map((r: any) => ({
        formSerialNumber: r.formSerialNumber,
        reportMonth: r.reportMonth,
        facilityPcpndtRegNumber: r.facilityPcpndtRegNumber,
        patientName: r.patientName,
        patientAge: r.patientAge,
        husbandOrFatherName: r.husbandOrFatherName,
        patientAddress: r.patientAddress,
        patientPhone: r.patientPhone,
        childrenLivingMale: r.childrenLivingMale,
        childrenLivingFemale: r.childrenLivingFemale,
        lmpDate: r.lmpDate,
        gestationWeeks: r.gestationWeeks,
        referringDoctorName: r.referringDoctorName,
        referringDoctorRegNo: r.referringDoctorRegNo,
        sonologistName: r.sonologistName,
        sonologistRegNo: r.sonologistRegNo,
        procedureIndications: Array.isArray(r.procedureIndications) ? r.procedureIndications : [],
        procedureType: r.procedureType,
        procedureDate: r.procedureDate,
        resultSummary: r.resultSummary,
        mtpAdvised: r.mtpAdvised,
        patientDeclarationSigned: r.patientDeclarationSigned,
        doctorDeclarationSigned: r.doctorDeclarationSigned,
        sexDeterminationProhibitedAck: r.sexDeterminationProhibitedAck,
        status: r.status
      }))
    });

    return reply
      .type('application/pdf')
      .header('Content-Disposition', `inline; filename="PCPNDT-Monthly-Register-${month}.pdf"`)
      .send(pdf);
  });
};
