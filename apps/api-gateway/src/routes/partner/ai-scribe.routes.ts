import type { FastifyPluginAsync } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { authenticate, requireRoles, requireTenantId } from '../../plugins/auth-guard.js';
import { parseWithSchema } from '../../plugins/request-validation.js';
import { aiScribeExtractionService } from '../../services/partner/AiScribeExtractionService.js';
import { auditRepository } from '../../repositories/core/AuditRepository.js';

const SoapSynthesisSchema = z.object({
  encounterId: z.string().trim().max(128).optional(),
  patientUhId: z.string().trim().min(1).max(64),
  patientName: z.string().trim().min(1).max(200),
  doctorName: z.string().trim().min(1).max(200),
  fullTranscript: z.string().trim().min(1, 'A non-empty clinical consultation transcript is required.'),
  languagePreference: z.string().trim().max(64).optional(),
  consentAccepted: z.boolean().optional(),
  escalateToPro: z.boolean().optional(),
  knownAllergies: z.array(z.string()).optional(),
  pastHistory: z.array(z.string()).optional()
});

const PackageFhirSchema = z.object({
  sessionId: z.string().trim().min(1).max(128),
  patientName: z.string().trim().min(1).max(200),
  doctorName: z.string().trim().min(1).max(200),
  doctorSignedOff: z.boolean(),
  assessment: z.object({ primaryDiagnosis: z.string().min(1) }),
  plan: z.object({ prescriptions: z.array(z.object({ drugName: z.string().min(1) })).default([]) }).optional()
});

const SCRIBE_ROLES = [
  'SUPER_ADMIN',
  'COMPANY_ADMIN',
  'HOSPITAL_ADMIN',
  'CLINIC_ADMIN',
  'CHIEF_MEDICAL_OFFICER',
  'DOCTOR',
  'NURSE'
] as const;

export const aiScribeRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', authenticate);
  fastify.addHook('preHandler', requireRoles(...SCRIBE_ROLES));

  // 1. Speech Transcription Endpoint — Fail-Closed (No Fake 0.982 Confidence on Raw Text Echo)
  fastify.post('/api/v1/partner/ai-scribe/stream-transcription', async (request, reply) => {
    const schema = z.object({
      language: z.string().trim().max(32).optional(),
      rawTranscriptChunk: z.string().trim().min(1),
      audioDurationSeconds: z.coerce.number().finite().positive().max(3600).optional()
    });
    const body = parseWithSchema<{ language?: string; rawTranscriptChunk: string; audioDurationSeconds?: number }>(schema, request.body, 'scribe transcription chunk');

    return reply.status(200).send({
      success: true,
      data: {
        chunkId: `SCRIBE-CHUNK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        languageDetected: body.language || null,
        processedText: body.rawTranscriptChunk,
        durationSeconds: body.audioDurationSeconds ?? null,
        confidenceScore: null,
        source: 'CLIENT_TRANSCRIPT_PASSTHROUGH',
        timestamp: new Date().toISOString()
      }
    });
  });

  // 2. Unified SOAP Extraction (Delegates to AiScribeExtractionService — Gemini 2.5 Flash/Pro or Explicit Offline Rule Parser)
  fastify.post('/api/v1/partner/ai-scribe/synthesize-soap', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const body = parseWithSchema<z.infer<typeof SoapSynthesisSchema>>(SoapSynthesisSchema, request.body, 'AI scribe SOAP synthesis');
    const startMs = Date.now();

    const extracted = await aiScribeExtractionService.extractSoapFromTranscript(request.session, {
      transcript: body.fullTranscript,
      patientContext: {
        patientName: body.patientName,
        knownAllergies: body.knownAllergies,
        pastHistory: body.pastHistory
      },
      consentAccepted: body.consentAccepted,
      escalateToPro: body.escalateToPro
    });

    const sessionId = `SOAP-AI-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    await auditRepository.recordEvent(
      {
        eventType: 'AI_SCRIBE_DRAFT_CREATED',
        resourceType: 'encounter',
        resourceId: body.encounterId || sessionId,
        tenantId,
        branchId: request.session.branchId,
        metadata: {
          sessionId,
          source: extracted.extractionMeta.source,
          model: extracted.extractionMeta.model,
          dpdpConsentVerified: extracted.extractionMeta.dpdpConsentVerified,
          phiRedacted: extracted.extractionMeta.phiRedacted,
          guardrailAlertCount: extracted.extractionMeta.guardrailAlerts.length,
          requiresDoctorSignOff: true
        }
      },
      request.session
    );

    return reply.status(201).send({
      success: true,
      data: {
        sessionId,
        clinicalVerificationStatus: 'DRAFT_AI_ASSISTED_REQUIRES_DOCTOR_SIGN_OFF',
        uhid: body.patientUhId,
        patientName: body.patientName,
        attendingDoctor: body.doctorName,
        extractionMeta: extracted.extractionMeta,
        soap: {
          subjective: {
            chiefComplaints: extracted.chiefComplaint,
            historyOfPresentIllness: extracted.subjective,
            patientReportedLanguage: body.languagePreference || null
          },
          objective: {
            notes: extracted.objective
          },
          assessment: {
            primaryDiagnosis: extracted.clinicalAssessment,
            diagnoses: extracted.diagnoses,
            requiresClinicianVerification: true
          },
          plan: {
            prescriptions: extracted.medications.map((m) => ({
              drugName: m.medicationName,
              strength: m.strength,
              dosage: m.dosage,
              frequency: m.frequency,
              duration: `${m.duration} ${m.durationUnit}`,
              instructions: m.instructions,
              requiresDoctorSignOff: true
            })),
            recommendedLabTests: extracted.recommendedLabTests,
            recommendedRadiologyTests: extracted.recommendedRadiologyTests,
            lifestyleAdvice: extracted.lifestyleAdvice,
            followUpDays: extracted.followUpDays,
            criticalAlerts: extracted.criticalAlerts
          }
        },
        synthesisTimeMs: Date.now() - startMs,
        requiresDoctorSignOff: true
      }
    });
  });

  // 3. Package Signed ABDM FHIR R4 Bundle (Hard-Blocks Unsigned AI Prescriptions!)
  fastify.post('/api/v1/partner/ai-scribe/package-fhir-bundle', async (request, reply) => {
    const tenantId = requireTenantId(request);
    const body = parseWithSchema<z.infer<typeof PackageFhirSchema>>(PackageFhirSchema, request.body, 'FHIR scribe bundle');

    if (body.doctorSignedOff !== true) {
      return reply.status(409).send({
        success: false,
        error: {
          code: 'DOCTOR_SIGN_OFF_REQUIRED',
          message: 'Unsigned AI-assisted prescriptions or SOAP drafts cannot be packaged or dispatched. Clinician sign-off (doctorSignedOff: true) is mandatory.'
        }
      });
    }

    const fhirBundleId = `FHIR-SCRIBE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const bundleHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex');

    await auditRepository.recordEvent(
      {
        eventType: 'AI_SCRIBE_PHYSICIAN_SIGNED_OFF',
        resourceType: 'fhir_bundle',
        resourceId: fhirBundleId,
        tenantId,
        branchId: request.session.branchId,
        metadata: {
          sessionId: body.sessionId,
          bundleHash,
          signedByUserId: request.session.userId,
          prescriptionCount: body.plan?.prescriptions?.length ?? 0
        }
      },
      request.session
    );

    const fhirResource = {
      resourceType: 'Bundle',
      id: fhirBundleId,
      type: 'document',
      timestamp: new Date().toISOString(),
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/OPConsultRecord'],
        securityHash: bundleHash
      },
      entry: [
        {
          fullUrl: `urn:uuid:${crypto.randomUUID()}`,
          resource: {
            resourceType: 'Encounter',
            status: 'finished',
            class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
            subject: { display: body.patientName },
            participant: [{ individual: { display: body.doctorName } }]
          }
        },
        {
          fullUrl: `urn:uuid:${crypto.randomUUID()}`,
          resource: {
            resourceType: 'Condition',
            clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active' }] },
            code: { text: body.assessment.primaryDiagnosis }
          }
        },
        ...(body.plan?.prescriptions || []).map((rx) => ({
          fullUrl: `urn:uuid:${crypto.randomUUID()}`,
          resource: {
            resourceType: 'MedicationRequest',
            status: 'active',
            intent: 'order',
            medicationCodeableConcept: { text: rx.drugName }
          }
        }))
      ]
    };

    return reply.status(201).send({
      success: true,
      message: 'Physician-signed ABDM FHIR R4 bundle created and audited.',
      data: {
        fhirBundleId,
        bundleHash,
        fhirResource
      }
    });
  });
};
