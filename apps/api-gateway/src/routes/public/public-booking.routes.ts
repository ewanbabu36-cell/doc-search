import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import {
  getDatabase,
  withSecurityContext,
  tenants,
  operationalPartners,
  operationalFacilities,
  operationalDepartments,
  doctorProfiles,
  patients,
  patientContacts,
  encounters,
  encounterQueues,
  eq,
  and,
  sql
} from '@docsearch/database';
import {
  resolveIndustryPreset,
  type IndustryVertical,
  AppError,
  ErrorCode,
  createLogger
} from '@docsearch/shared-core';
import { activationMailerService } from '../../services/mail/ActivationMailerService.js';
import { MetaWhatsAppClient } from '../../services/partner/MetaWhatsAppClient.js';
import { priceResolutionEngine } from '../../services/partner/PriceResolutionEngine.js';

const logger = createLogger('public-booking-routes');
const whatsAppClient = new MetaWhatsAppClient();

const ConfirmBookingSchema = z.object({
  customerName: z.string().trim().min(2, 'Customer name must be at least 2 characters'),
  customerMobile: z.string().trim().min(10, 'Valid 10-digit mobile number required'),
  customerEmail: z.string().email().optional().or(z.literal('')),
  providerId: z.string().min(1, 'Provider ID is required'),
  providerName: z.string().min(1, 'Provider name is required'),
  providerRole: z.string().optional(),
  slot: z.string().min(1, 'Slot is required'),
  date: z.string().optional(),
  fee: z.number().nonnegative().optional().default(0),
  intakeValues: z.record(z.string(), z.unknown()).optional().default({})
});

export async function publicBookingRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Helper: Find tenant and vertical from slug
   */
  async function resolveTenantAndVertical(portalSlug: string) {
    const db = getDatabase();
    const cleanSlug = portalSlug.trim().toLowerCase();

    // 1. Look up in core.tenants by exact slug or metadata.portalSlug
    let matchedTenant: any = null;
    try {
      const tenantRows = await db
        .select()
        .from(tenants)
        .where(eq(tenants.slug, cleanSlug))
        .limit(1);

      if (tenantRows.length > 0) {
        matchedTenant = tenantRows[0];
      }
    } catch (err) {
      logger.warn('Failed querying tenants by slug, checking operational partners', { error: String(err) });
    }

    // 2. If not found by slug, search operationalPartners or metadata
    if (!matchedTenant) {
      try {
        const partnerRows = await db
          .select()
          .from(operationalPartners)
          .where(eq(operationalPartners.partnerCode, cleanSlug.toUpperCase()))
          .limit(1);
        const partner = partnerRows[0];
        if (partner) {
          matchedTenant = {
            id: partner.tenantId,
            name: partner.legalBusinessName,
            slug: cleanSlug,
            type: partner.partnerType,
            metadata: partner.metadata
          };
        }
      } catch {
        // Continue fallback
      }
    }

    // 3. Fallback resolution for slug heuristics if DB tenant is not yet seeded
    let vertical: IndustryVertical = 'HEALTHCARE';
    const slugUpper = cleanSlug.toUpperCase();
    if (slugUpper.includes('SALON') || slugUpper.includes('SPA')) {
      vertical = 'SALON_SPA';
    } else if (slugUpper.includes('AUTO') || slugUpper.includes('GARAGE') || slugUpper.includes('WORKSHOP')) {
      vertical = 'AUTO_SERVICE';
    } else if (slugUpper.includes('LEGAL') || slugUpper.includes('LAW')) {
      vertical = 'LEGAL_CONSULTING';
    } else if (slugUpper.includes('FITNESS') || slugUpper.includes('GYM')) {
      vertical = 'FITNESS_SPORTS';
    } else if (slugUpper.includes('EDU') || slugUpper.includes('COACH')) {
      vertical = 'EDUCATION_COACHING';
    } else if (matchedTenant?.metadata?.vertical) {
      vertical = matchedTenant.metadata.vertical as IndustryVertical;
    }

    const preset = resolveIndustryPreset(vertical);
    const tenantName = matchedTenant?.name || cleanSlug
      .replace(/^tenant-/, '')
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ') || preset.name;

    const tenantId: string | undefined = matchedTenant?.id;
    if (!tenantId) {
      throw new AppError({
        message: `Public portal slug "${portalSlug}" not found or inactive.`,
        statusCode: 404,
        code: ErrorCode.NOT_FOUND
      });
    }

    return {
      tenantId,
      tenantName,
      cleanSlug,
      vertical,
      preset,
      isRealTenant: Boolean(matchedTenant)
    };
  }

  /**
   * 1. GET /api/v1/public/booking/:portalSlug/meta
   * Returns public tenant branding, resolved vertical preset, and active service providers
   */
  app.get('/api/v1/public/booking/:portalSlug/meta', async (request: FastifyRequest, reply: FastifyReply) => {
    const { portalSlug } = request.params as { portalSlug: string };
    const resolved = await resolveTenantAndVertical(portalSlug);
    const db = getDatabase();

    // Query active providers/staff from DB if available
    let dynamicProviders: Array<{ id: string; name: string; role: string; fee: number; rating: string }> = [];
    try {
      const doctors = await db
        .select()
        .from(doctorProfiles)
        .where(eq(doctorProfiles.tenantId, resolved.tenantId))
        .limit(10);

      if (doctors.length > 0) {
        dynamicProviders = doctors.map((d: any) => ({
          id: d.id,
          name: d.fullName || `Dr. ${d.firstName || ''} ${d.lastName || ''}`.trim(),
          role: d.primarySpecialty || 'Senior Specialist',
          fee: d.consultationFee ? Number(d.consultationFee) : 500,
          rating: '4.9 ★'
        }));
      }
    } catch {
      // Use vertical preset defaults if DB tables are empty
    }

    if (dynamicProviders.length === 0) {
      switch (resolved.vertical) {
        case 'SALON_SPA':
          dynamicProviders = [
            { id: 'prov-salon-1', name: 'Master Stylist Pooja Sharma', role: 'Creative Director', fee: 800, rating: '4.9 ★' },
            { id: 'prov-salon-2', name: 'Therapist Rahul Verma', role: 'Senior Spa Specialist', fee: 1200, rating: '4.8 ★' },
            { id: 'prov-salon-3', name: 'Colorist Anita Roy', role: 'Hair Aesthetician', fee: 950, rating: '4.9 ★' }
          ];
          break;
        case 'AUTO_SERVICE':
          dynamicProviders = [
            { id: 'prov-auto-1', name: 'Bay 1 — Hydraulic Lift (Express)', role: 'Lead Mechanic Vikram', fee: 1500, rating: '4.9 ★' },
            { id: 'prov-auto-2', name: 'Bay 2 — Electronic OBD Scan & AC', role: 'Diagnostic Tech Sanjay', fee: 1200, rating: '4.8 ★' },
            { id: 'prov-auto-3', name: 'Bay 3 — Body Detailing & Ceramic', role: 'Detailing Specialist Amar', fee: 3500, rating: '5.0 ★' }
          ];
          break;
        case 'LEGAL_CONSULTING':
          dynamicProviders = [
            { id: 'prov-legal-1', name: 'Adv. Rajeshwar Sen (High Court)', role: 'Corporate & Arbitration Partner', fee: 3000, rating: '5.0 ★' },
            { id: 'prov-legal-2', name: 'Adv. Meenakshi Sundaram', role: 'Civil & Property Advisory', fee: 2000, rating: '4.9 ★' },
            { id: 'prov-legal-3', name: 'CA Rohan Kulkarni', role: 'Taxation & GST Retainer', fee: 1800, rating: '4.8 ★' }
          ];
          break;
        case 'FITNESS_SPORTS':
          dynamicProviders = [
            { id: 'prov-fit-1', name: 'Coach Devendra Negi', role: 'Elite Strength & Conditioning', fee: 1000, rating: '4.9 ★' },
            { id: 'prov-fit-2', name: 'Badminton Court 1 (Synthetic Wooden)', role: 'Match Booking & Training', fee: 600, rating: '4.8 ★' },
            { id: 'prov-fit-3', name: 'Nutritionist Shweta Kapoor', role: 'Sports Diet & Performance', fee: 1500, rating: '5.0 ★' }
          ];
          break;
        case 'EDUCATION_COACHING':
          dynamicProviders = [
            { id: 'prov-edu-1', name: 'Prof. Alok Mukherjee', role: 'JEE / NEET Advanced Physics', fee: 1200, rating: '5.0 ★' },
            { id: 'prov-edu-2', name: 'Dr. Sunita Bansal', role: 'Organic Chemistry Masterclass', fee: 1000, rating: '4.9 ★' },
            { id: 'prov-edu-3', name: 'Er. Kunal Deshmukh', role: 'Calculus & Linear Algebra', fee: 900, rating: '4.8 ★' }
          ];
          break;
        default:
          dynamicProviders = [
            { id: 'prov-health-1', name: 'Dr. Ananya Iyer, MD', role: 'Senior Consultant Physician', fee: 600, rating: '4.9 ★' },
            { id: 'prov-health-2', name: 'Dr. Rajesh Deshmukh, MS', role: 'Orthopedic Specialist', fee: 800, rating: '4.8 ★' },
            { id: 'prov-health-3', name: 'Dr. Meera Nambiar, DNB', role: 'Dermatologist & Cosmetologist', fee: 700, rating: '5.0 ★' }
          ];
      }
    }

    return reply.status(200).send({
      success: true,
      data: {
        tenantId: resolved.tenantId,
        tenantName: resolved.tenantName,
        portalSlug: resolved.cleanSlug,
        vertical: resolved.vertical,
        preset: resolved.preset,
        providers: dynamicProviders
      }
    });
  });

  /**
   * 2. GET /api/v1/public/booking/:portalSlug/availability
   * Returns date slots with real-time booked/available status for a provider
   */
  app.get('/api/v1/public/booking/:portalSlug/availability', async (request: FastifyRequest, reply: FastifyReply) => {
    const { portalSlug } = request.params as { portalSlug: string };
    const query = request.query as { providerId?: string; date?: string };
    const resolved = await resolveTenantAndVertical(portalSlug);
    const dateStr = query.date || new Date().toISOString().split('T')[0];
    const db = getDatabase();

    const standardSlots = [
      '09:00 AM', '09:45 AM', '10:30 AM', '11:15 AM',
      '12:00 PM', '02:00 PM', '02:45 PM', '03:30 PM',
      '04:15 PM', '05:00 PM', '05:45 PM', '06:30 PM'
    ];

    // Check existing encounters booked for provider on date
    const bookedSlotSet = new Set<string>();
    try {
      const bookedRows = await db
        .select()
        .from(encounters)
        .where(
          and(
            eq(encounters.tenantId, resolved.tenantId),
            sql`metadata->>'slotDate' = ${dateStr}`
          )
        );

      for (const row of bookedRows) {
        const slot = (row.metadata as any)?.slot || (row.metadata as any)?.startTime;
        if (slot) bookedSlotSet.add(slot);
      }
    } catch {
      // Non-fatal if table not yet migrated
    }

    const slots = standardSlots.map((time) => ({
      time,
      available: !bookedSlotSet.has(time),
      reason: bookedSlotSet.has(time) ? 'BOOKED' : 'OPEN'
    }));

    return reply.status(200).send({
      success: true,
      data: {
        portalSlug,
        date: dateStr,
        providerId: query.providerId || null,
        slots
      }
    });
  });

  /**
   * 3. POST /api/v1/public/booking/:portalSlug/confirm
   * Validates, creates/links patient, records encounter in PostgreSQL, reserves slot, and triggers notifications
   */
  app.post(
    '/api/v1/public/booking/:portalSlug/confirm',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const { portalSlug } = request.params as { portalSlug: string };
    const resolved = await resolveTenantAndVertical(portalSlug);

    const parseResult = ConfirmBookingSchema.safeParse(request.body);
    if (!parseResult.success) {
      throw AppError.badRequest(`Invalid booking details: ${parseResult.error.issues.map(e => e.message).join(', ')}`);
    }

    const {
      customerName,
      customerMobile,
      customerEmail,
      providerId,
      providerName,
      providerRole,
      slot,
      date,
      intakeValues
    } = parseResult.data;

    const db = getDatabase();
    const bookingDate = date || new Date().toISOString().split('T')[0];
    const tokenSeq = crypto.randomInt(1000, 10000);
    const tokenNumber = `${resolved.preset.vertical.slice(0, 3)}-${tokenSeq}`;

    let resolvedPatientId: string = crypto.randomUUID();
    const encounterId: string = crypto.randomUUID();

    // Strict tenant-scoped operational hierarchy lookup — ZERO cross-tenant LIMIT 1 fallback!
    const [partnerRow] = await db.select().from(operationalPartners).where(eq(operationalPartners.tenantId, resolved.tenantId)).limit(1);
    const [facRow] = await db.select().from(operationalFacilities).where(eq(operationalFacilities.tenantId, resolved.tenantId)).limit(1);
    if (!partnerRow?.id || !facRow?.id) {
      throw new AppError({
        message: 'Partner operational branch is not fully provisioned for online booking yet.',
        statusCode: 503,
        code: ErrorCode.SERVICE_UNAVAILABLE
      });
    }
    const partnerId: string = partnerRow.id;
    const branchId: string = facRow.id;
    const orgId: string = facRow.organizationId;
    const [deptRow] = await db.select().from(operationalDepartments).where(eq(operationalDepartments.tenantId, resolved.tenantId)).limit(1);
    const departmentId: string | null = deptRow?.id || null;

    // Server-authoritative consultation fee resolution — NEVER trust client-submitted fee!
    const quote = await withSecurityContext(
      db,
      { tenantId: resolved.tenantId, isSuperAdmin: false, userId: 'public-booking-quote' } as any,
      (tx) =>
        priceResolutionEngine.resolveQuote(
          {
            tenantId: resolved.tenantId,
            branchId,
            domain: 'CONSULTATION',
            doctorId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(providerId) ? providerId : null,
            specialtyCode: providerRole || null,
            consultationType: 'NEW_PATIENT',
            quantity: 1
          },
          tx
        )
    );
    const authoritativeFee: number | null = quote.priceResolved ? quote.grandTotal : null;
    const feePending: boolean = !quote.priceResolved;

    try {
      // 1. Check or create patient by mobile number
      const normalizedPhone = customerMobile.replace(/\D/g, '').slice(-10);
      const existingContacts = await db
        .select()
        .from(patientContacts)
        .where(and(eq(patientContacts.tenantId, resolved.tenantId), eq(patientContacts.primaryMobile, normalizedPhone)))
        .limit(1);

      if (existingContacts.length > 0 && existingContacts[0]?.patientId) {
        resolvedPatientId = existingContacts[0].patientId;
      } else {
        // Create new patient record
        const nameParts = customerName.trim().split(' ');
        const firstName = nameParts[0] || customerName;
        const lastName = nameParts.slice(1).join(' ') || 'Client';
        const mrn = `MRN-${normalizedPhone.slice(-6)}-${Date.now().toString(36).slice(-3).toUpperCase()}`;

        try {
          await db.insert(patients).values({
            id: resolvedPatientId,
            tenantId: resolved.tenantId,
            partnerId,
            organizationId: orgId,
            branchId,
            mrn,
            patientCode: `PT-${normalizedPhone}`,
            firstName,
            lastName,
            dateOfBirth: '1995-01-01',
            gender: 'OTHER',
            metadata: { source: 'PUBLIC_PORTAL', vertical: resolved.vertical }
          } as any);

          await db.insert(patientContacts).values({
            id: crypto.randomUUID(),
            tenantId: resolved.tenantId,
            partnerId,
            patientId: resolvedPatientId,
            primaryMobile: normalizedPhone,
            email: customerEmail || null
          } as any);
        } catch (insertErr) {
          logger.error('Patient insert failed during public booking', { error: String(insertErr) });
          throw new AppError({
            message: 'Unable to register patient record for this booking. Please try again or contact the clinic desk.',
            statusCode: 503,
            code: ErrorCode.SERVICE_UNAVAILABLE
          });
        }
      }

      // 2. Insert encounter record
      try {
        const encounterNumber = `ENC-${Date.now().toString(36).toUpperCase()}-${tokenSeq}`;
        await db.insert(encounters).values({
          id: encounterId,
          tenantId: resolved.tenantId,
          partnerId,
          organizationId: orgId,
          branchId,
          departmentId: departmentId || undefined,
          patientId: resolvedPatientId,
          encounterNumber,
          encounterType: 'APPOINTMENT',
          status: 'REGISTERED',
          chiefComplaint: `Online Booking: ${providerName}`,
          registeredAt: new Date(),
          metadata: {
            tokenNumber,
            slot,
            slotDate: bookingDate,
            providerId,
            providerName,
            providerRole,
            fee: authoritativeFee,
            feePending,
            priceResolutionSource: quote.resolutionSource,
            termsVersionId: quote.termsVersionId,
            customIntake: intakeValues,
            source: 'PUBLIC_UNIVERSAL_BOOKING_PORTAL'
          }
        } as any);

        // 3. Insert into queue
        await db.insert(encounterQueues).values({
          id: crypto.randomUUID(),
          tenantId: resolved.tenantId,
          partnerId,
          organizationId: orgId,
          branchId,
          departmentId: departmentId || undefined,
          encounterId,
          tokenNumber,
          queueDate: bookingDate,
          queueStatus: 'WAITING',
          estimatedWaitMinutes: 10,
          metadata: { providerName, slot }
        } as any);
      } catch (encErr) {
        logger.error('Encounter insert error during public booking', { error: String(encErr) });
        throw new AppError({
          message: 'Unable to reserve appointment slot right now. Please try again.',
          statusCode: 503,
          code: ErrorCode.SERVICE_UNAVAILABLE
        });
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.error('Error during public booking database write', err);
      throw new AppError({
        message: 'Public booking persistence failed. Please retry.',
        statusCode: 503,
        code: ErrorCode.SERVICE_UNAVAILABLE
      });
    }

    // 4. Dispatch Email Confirmation if email provided
    if (customerEmail && typeof customerEmail === 'string' && customerEmail.trim()) {
      const emailRecipient: string = customerEmail.trim();
      void activationMailerService.dispatchBookingConfirmationEmail({
        tenantName: resolved.tenantName,
        email: emailRecipient,
        customerName: customerName.trim(),
        providerName,
        slot,
        date: String(bookingDate),
        token: tokenNumber,
        fee: authoritativeFee ?? 0,
        industryType: resolved.vertical
      });
    }

    // 5. Dispatch WhatsApp notification if configured
    if (whatsAppClient.isConfigured()) {
      void whatsAppClient.sendTextMessage(
        customerMobile,
        `Your appointment at ${resolved.tenantName} is confirmed! Token: ${tokenNumber}, Provider: ${providerName}, Slot: ${bookingDate} at ${slot}.`
      );
    }

    logger.info('Public universal booking confirmed & persisted', {
      token: tokenNumber,
      tenantId: resolved.tenantId,
      portalSlug,
      customerMobile
    });

    const rawDigits = customerMobile.trim().replace(/\D/g, '');
    const maskedMobile = rawDigits.length >= 10
      ? `******${rawDigits.slice(-4)}`
      : '******';
    const maskedPatientRef = `PT-${rawDigits.slice(-4)}`;

    return reply.status(201).send({
      success: true,
      data: {
        token: tokenNumber,
        encounterId,
        patientReference: maskedPatientRef,
        tenantName: resolved.tenantName,
        vertical: resolved.vertical,
        badgeIcon: resolved.preset.badgeIcon,
        customerName: customerName.trim(),
        customerMobile: maskedMobile,
        customerEmail: customerEmail?.trim() || null,
        provider: providerName,
        providerRole: providerRole || 'Specialist',
        slot,
        date: bookingDate,
        fee: authoritativeFee,
        feePending,
        priceResolutionSource: quote.resolutionSource,
        termsVersionId: quote.termsVersionId,
        intakeSummary: intakeValues,
        bookedAt: new Date().toISOString()
      }
    });
  });

  /**
   * 4. GET /api/v1/public/marketplace/doctors
   * Public read-only listing of real published doctors from PostgreSQL (zero mock rows).
   */
  app.get('/api/v1/public/marketplace/doctors', async (request: FastifyRequest, reply: FastifyReply) => {
    const db = getDatabase();
    const query = (request.query as Record<string, string | undefined>) || {};
    const search = (query['q'] || '').trim().toLowerCase();

    try {
      const rows = await withSecurityContext(
        db,
        {
          tenantId: '00000000-0000-4000-8000-000000000000',
          userId: 'public-marketplace-directory',
          isSuperAdmin: true
        },
        async (tx) => {
          const result = await tx.execute(sql`
            SELECT
              dp.id,
              os."fullName" AS display_name,
              dp.primary_specialty AS specialization,
              dp.qualification,
              dp.experience_years,
              dp.telehealth_eligible,
              dp.metadata AS doctor_metadata,
              t.name AS hospital_name,
              t.slug AS portal_slug
            FROM clinical.doctor_profiles dp
            INNER JOIN clinical.operational_staff os ON os.id = dp.staff_id AND os.tenant_id = dp.tenant_id
            INNER JOIN core.tenants t ON t.id = dp.tenant_id
            WHERE dp.status = 'ACTIVE'
            ORDER BY os."fullName" ASC
            LIMIT 50
          `);
          return (result.rows || []) as Array<Record<string, unknown>>;
        }
      );

      const doctors = rows
        .map((r) => {
          const meta = (r['doctor_metadata'] && typeof r['doctor_metadata'] === 'object')
            ? (r['doctor_metadata'] as Record<string, unknown>)
            : {};
          const rawFee = meta['consultationFee'] ?? meta['consultation_fee'];
          const feeNum = rawFee !== null && rawFee !== undefined && Number.isFinite(Number(rawFee)) ? Number(rawFee) : null;
          return {
            id: String(r['id'] || ''),
            name: String(r['display_name'] || '').trim(),
            degree: String(r['qualification'] || '').trim() || 'Qualification on file',
            specialty: String(r['specialization'] || '').trim() || 'General Medicine',
            experienceYears: typeof r['experience_years'] === 'number' ? r['experience_years'] : null,
            hospitalName: String(r['hospital_name'] || '').trim() || 'Partner Facility',
            portalSlug: r['portal_slug'] ? String(r['portal_slug']) : null,
            consultationFee: feeNum,
            isOnlineForVideo: String(r['telehealth_eligible'] || '').toUpperCase() === 'TRUE'
          };
        })
        .filter((d) => {
          if (!d.name) return false;
          if (!search) return true;
          return (
            d.name.toLowerCase().includes(search) ||
            d.specialty.toLowerCase().includes(search) ||
            d.hospitalName.toLowerCase().includes(search)
          );
        });

      return reply.status(200).send({
        success: true,
        data: doctors,
        source: 'POSTGRESQL_LIVE'
      });
    } catch (err) {
      logger.warn('Public marketplace doctors query unavailable', { error: String(err) });
      return reply.status(503).send({
        success: false,
        error: 'MARKETPLACE_UNAVAILABLE',
        message: 'Public doctor directory is temporarily unavailable.',
        data: []
      });
    }
  });
}
