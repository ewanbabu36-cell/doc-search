import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppError, ErrorCode, createLogger } from '@docsearch/shared-core';
import type { SessionContext } from '@docsearch/auth';
import type { ExtractSoapRequest, ExtractedSoapClinicalDto } from '@docsearch/api-contracts';
import { entitlementService } from '../company/EntitlementService.js';

const logger = createLogger('ai-scribe-extraction-service');

export interface ScribeExtractionMeta {
  source: 'GEMINI_2_5_FLASH' | 'GEMINI_2_5_PRO' | 'OFFLINE_RULE_PARSER';
  model: string | null;
  confidenceScore: null;
  requiresDoctorSignOff: true;
  dpdpConsentVerified: boolean;
  phiRedacted: boolean;
  guardrailAlerts: string[];
}

export interface SafeExtractedSoapResult extends ExtractedSoapClinicalDto {
  extractionMeta: ScribeExtractionMeta;
}

const MedicationSchema = z.object({
  medicationName: z.string().min(1),
  strength: z.string().default(''),
  dosage: z.string().default(''),
  frequency: z.string().default(''),
  duration: z.coerce.number().int().positive().max(365).default(5),
  durationUnit: z.string().default('DAYS'),
  beforeAfterFood: z
    .enum(['AFTER_FOOD', 'BEFORE_FOOD', 'WITH_FOOD', 'BEDTIME', 'EMPTY_STOMACH'])
    .default('AFTER_FOOD'),
  instructions: z.string().default('')
});

const LlmSoapSchema = z.object({
  chiefComplaint: z.string().min(1),
  subjective: z.string().default(''),
  objective: z.string().default(''),
  clinicalAssessment: z.string().default(''),
  treatmentPlan: z.string().default(''),
  diagnoses: z.array(z.object({ code: z.string(), name: z.string(), confidence: z.number().min(0).max(100) })).default([]),
  medications: z.array(MedicationSchema).default([]),
  recommendedLabTests: z.array(z.string()).default([]),
  recommendedRadiologyTests: z.array(z.string()).default([]),
  lifestyleAdvice: z.array(z.string()).default([]),
  followUpDays: z.string().default('Clinician review'),
  criticalAlerts: z.array(z.string()).default([])
});

interface MedicationMatchRule {
  brandKeywords: string[];
  canonicalName: string;
  defaultStrength: string;
  defaultFrequency: string;
  defaultDuration: number;
  defaultBeforeAfterFood: 'AFTER_FOOD' | 'BEFORE_FOOD' | 'WITH_FOOD' | 'BEDTIME' | 'EMPTY_STOMACH';
  defaultInstructions: string;
  drugClass: 'ANALGESIC' | 'ANTIBIOTIC_PENICILLIN' | 'ANTIBIOTIC_MACROLIDE' | 'NSAID' | 'PPI' | 'ANTIHISTAMINE' | 'ANTIHYPERTENSIVE' | 'ANTIDIABETIC' | 'OTHER';
}

const INDIAN_FORMULARY_RULES: MedicationMatchRule[] = [
  {
    brandKeywords: ['paracetamol', 'dolo', 'calpol', 'crocin', 'p-650', 'pacimol'],
    canonicalName: 'Tab Paracetamol',
    defaultStrength: '650mg',
    defaultFrequency: '1 - 0 - 1',
    defaultDuration: 3,
    defaultBeforeAfterFood: 'AFTER_FOOD',
    defaultInstructions: 'After meals if temperature > 100°F',
    drugClass: 'ANALGESIC'
  },
  {
    brandKeywords: ['azithral', 'azee', 'azithromycin', 'zithromax'],
    canonicalName: 'Tab Azithromycin',
    defaultStrength: '500mg',
    defaultFrequency: '1 - 0 - 0',
    defaultDuration: 3,
    defaultBeforeAfterFood: 'BEFORE_FOOD',
    defaultInstructions: 'Once daily for 3 days',
    drugClass: 'ANTIBIOTIC_MACROLIDE'
  },
  {
    brandKeywords: ['augmentin', 'moxikind-cv', 'moxikind cv', 'clavam', 'amoxicillin'],
    canonicalName: 'Tab Amoxicillin + Potassium Clavulanate',
    defaultStrength: '625mg',
    defaultFrequency: '1 - 0 - 1',
    defaultDuration: 5,
    defaultBeforeAfterFood: 'AFTER_FOOD',
    defaultInstructions: 'After meals; verify penicillin allergy status before signing.',
    drugClass: 'ANTIBIOTIC_PENICILLIN'
  },
  {
    brandKeywords: ['pantocid dsr', 'pantodac dsr', 'pan-d', 'pan d', 'pantocid', 'pan 40', 'pantoprazole'],
    canonicalName: 'Tab Pantoprazole',
    defaultStrength: '40mg',
    defaultFrequency: '1 - 0 - 0',
    defaultDuration: 5,
    defaultBeforeAfterFood: 'BEFORE_FOOD',
    defaultInstructions: 'Morning 30 mins before breakfast',
    drugClass: 'PPI'
  },
  {
    brandKeywords: ['diclofenac', 'voveran', 'aceclofenac', 'zerodol', 'ibuprofen', 'combiflam', 'brufen'],
    canonicalName: 'Tab NSAID (Review Renal Function)',
    defaultStrength: '400mg',
    defaultFrequency: '1 - 0 - 1',
    defaultDuration: 3,
    defaultBeforeAfterFood: 'AFTER_FOOD',
    defaultInstructions: 'After meals — avoid in renal impairment, CKD, or nephrolithiasis.',
    drugClass: 'NSAID'
  },
  {
    brandKeywords: ['montair lc', 'montek lc', 'cetirizine', 'cetzine', 'okacet'],
    canonicalName: 'Tab Cetirizine / Montelukast-Levocetirizine',
    defaultStrength: '10mg',
    defaultFrequency: '0 - 0 - 1',
    defaultDuration: 5,
    defaultBeforeAfterFood: 'BEDTIME',
    defaultInstructions: 'At bedtime with water',
    drugClass: 'ANTIHISTAMINE'
  },
  {
    brandKeywords: ['telma', 'telmisartan'],
    canonicalName: 'Tab Telmisartan',
    defaultStrength: '40mg',
    defaultFrequency: '1 - 0 - 0',
    defaultDuration: 30,
    defaultBeforeAfterFood: 'AFTER_FOOD',
    defaultInstructions: 'Daily morning after breakfast',
    drugClass: 'ANTIHYPERTENSIVE'
  },
  {
    brandKeywords: ['glycomet', 'metformin'],
    canonicalName: 'Tab Metformin HCl',
    defaultStrength: '500mg',
    defaultFrequency: '1 - 0 - 1',
    defaultDuration: 30,
    defaultBeforeAfterFood: 'AFTER_FOOD',
    defaultInstructions: 'With or immediately after meals',
    drugClass: 'ANTIDIABETIC'
  }
];

/**
 * Strips direct personal identifiers (PHI) prior to sending clinical text to an external LLM API (DPDP minimization).
 */
export function redactPhiForLlm(text: string): string {
  return text
    .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, '[REDACTED_ID]')
    .replace(/(?:\+91[-\s]?)?[6-9]\d{9}\b/g, '[REDACTED_PHONE]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\b\d{2}-\d{4}-\d{4}-\d{4}\b/g, '[REDACTED_ABHA]')
    .replace(/\b(?:UHID|MRN)[-\s#:]*[A-Z0-9-]+\b/gi, '[REDACTED_MRN]');
}

/**
 * Deterministic post-extraction clinical safety guardrail pass.
 * Enforces penicillin allergy quarantine, renal NSAID warning, and duplicate therapy detection.
 */
export function applyClinicalSafetyGuardrails(
  dto: ExtractedSoapClinicalDto,
  transcript: string,
  patientContext?: ExtractSoapRequest['patientContext']
): { dto: ExtractedSoapClinicalDto; guardrailAlerts: string[] } {
  const lower = transcript.toLowerCase();
  const allergyText = (patientContext?.knownAllergies || []).join(' ').toLowerCase();
  const historyText = (patientContext?.pastHistory || []).join(' ').toLowerCase();

  const isPenicillinAllergic =
    /penicillin|amoxicillin|augmentin|beta[- ]?lactam/.test(allergyText) ||
    /(?:penicillin|amoxicillin)\s*allergy|allergic\s*to\s*(?:penicillin|amoxicillin)/.test(lower);
  const hasRenalRisk =
    /ckd|renal|kidney|nephro|creatinine/.test(historyText) ||
    /kidney|stone|pathri|renal|ckd|creatinine/.test(lower);

  const guardrailAlerts: string[] = [];
  const safeMeds: ExtractedSoapClinicalDto['medications'] = [];
  const seenGeneric = new Set<string>();

  for (const med of dto.medications) {
    const nameLower = med.medicationName.toLowerCase();

    if (isPenicillinAllergic && /amoxicillin|augmentin|penicillin|ampicillin|clavam|moxikind/.test(nameLower)) {
      guardrailAlerts.push(
        `CRITICAL_ALLERGY_BLOCK: Removed '${med.medicationName}' due to documented penicillin/beta-lactam allergy.`
      );
      continue;
    }

    if (hasRenalRisk && /diclofenac|aceclofenac|ibuprofen|nsaid|naproxen|ketorolac|combiflam|zerodol/.test(nameLower)) {
      guardrailAlerts.push(
        `RENAL_SAFETY_WARNING: Quarantined nephrotoxic NSAID '${med.medicationName}' due to renal history/risk. Select renally safe alternative.`
      );
      continue;
    }

    const dedupeKey = nameLower.replace(/[^a-z0-9]/g, '').slice(0, 14);
    if (seenGeneric.has(dedupeKey)) {
      guardrailAlerts.push(`DUPLICATE_THERAPY_WARNING: Duplicate medication '${med.medicationName}' flagged for clinician review.`);
      continue;
    }
    seenGeneric.add(dedupeKey);
    safeMeds.push(med);
  }

  const mergedAlerts = Array.from(new Set([...(dto.criticalAlerts || []), ...guardrailAlerts]));
  return {
    dto: {
      ...dto,
      medications: safeMeds,
      criticalAlerts: mergedAlerts
    },
    guardrailAlerts
  };
}

export class AiScribeExtractionService {
  /**
   * Unified extraction pipeline:
   * 1. Validates non-empty transcript + entitlement + DPDP consent flag (for cloud LLM calls).
   * 2. Uses official @google/genai (`gemini-2.5-flash` / `gemini-2.5-pro`) when GEMINI_API_KEY is configured.
   * 3. Fails closed with 503 FEATURE_NOT_CONFIGURED unless ALLOW_OFFLINE_RULE_PARSER=true is explicitly enabled.
   * 4. Always runs deterministic safety guardrails and enforces requiresDoctorSignOff: true.
   */
  async extractSoapFromTranscript(
    session: SessionContext,
    input: ExtractSoapRequest & { consentAccepted?: boolean | undefined; escalateToPro?: boolean | undefined; allowOfflineFallback?: boolean | undefined }
  ): Promise<SafeExtractedSoapResult> {
    if (!input.transcript || !input.transcript.trim()) {
      throw AppError.badRequest('Transcript text cannot be empty');
    }

    const isEntitled = await entitlementService.canAccess(session, 'MODULE_AI_COPILOT');
    if (!isEntitled) {
      throw AppError.forbidden("Commercial entitlement 'MODULE_AI_COPILOT' required for AI Scribe extraction");
    }

    const transcript = input.transcript.trim();
    const patientContext = input.patientContext;
    const geminiKey = process.env['GEMINI_API_KEY']?.trim();

    if (geminiKey) {
      if (input.consentAccepted !== true) {
        throw new AppError({
          message: 'Explicit DPDP recording/processing consent (consentAccepted: true) is required before sending transcripts to external AI.',
          code: ErrorCode.VALIDATION_ERROR,
          statusCode: 400
        });
      }

      const modelName = input.escalateToPro
        ? (process.env['GEMINI_ESCALATION_MODEL'] || 'gemini-2.5-pro')
        : (process.env['GEMINI_SCRIBE_MODEL'] || 'gemini-2.5-flash');
      const redactedTranscript = redactPhiForLlm(transcript);

      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const prompt = this.buildClinicalPrompt(redactedTranscript, patientContext);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.1 }
        });

        const rawText = response.text || '';
        const parsed = LlmSoapSchema.parse(JSON.parse(rawText));
        const normalized: ExtractedSoapClinicalDto = {
          ...parsed,
          medications: parsed.medications.map((m, idx) => ({ ...m, id: `med-${Date.now()}-${idx}` }))
        };
        const guarded = applyClinicalSafetyGuardrails(normalized, transcript, patientContext);

        return {
          ...guarded.dto,
          extractionMeta: {
            source: input.escalateToPro ? 'GEMINI_2_5_PRO' : 'GEMINI_2_5_FLASH',
            model: modelName,
            confidenceScore: null,
            requiresDoctorSignOff: true,
            dpdpConsentVerified: true,
            phiRedacted: true,
            guardrailAlerts: guarded.guardrailAlerts
          }
        };
      } catch (err) {
        logger.warn('Gemini 2.5 extraction failed', { error: err instanceof Error ? err.message : String(err) });
        if (process.env['ALLOW_OFFLINE_RULE_PARSER'] !== 'true' && !input.allowOfflineFallback) {
          throw new AppError({
            message: 'External AI Scribe extraction failed. Please complete clinical documentation manually or retry.',
            code: ErrorCode.INTERNAL_SERVER_ERROR,
            statusCode: 502
          });
        }
      }
    }

    const offlinePermitted =
      process.env['ALLOW_OFFLINE_RULE_PARSER'] === 'true' ||
      (process.env['NODE_ENV'] !== 'production' && input.allowOfflineFallback === true);

    if (!offlinePermitted) {
      throw new AppError({
        message:
          'AI Scribe live model (GEMINI_API_KEY) is not configured and offline rule parser fallback is disabled. Set GEMINI_API_KEY (or ALLOW_OFFLINE_RULE_PARSER=true for explicitly badged rule-based drafts).',
        code: ErrorCode.INTERNAL_SERVER_ERROR,
        statusCode: 503
      });
    }

    const draft = this.extractWithDeterministicParser(transcript, patientContext);
    const guarded = applyClinicalSafetyGuardrails(draft, transcript, patientContext);
    return {
      ...guarded.dto,
      extractionMeta: {
        source: 'OFFLINE_RULE_PARSER',
        model: null,
        confidenceScore: null,
        requiresDoctorSignOff: true,
        dpdpConsentVerified: input.consentAccepted === true,
        phiRedacted: false,
        guardrailAlerts: guarded.guardrailAlerts
      }
    };
  }

  private buildClinicalPrompt(redactedTranscript: string, patientContext?: ExtractSoapRequest['patientContext']): string {
    return `
You are a clinical documentation assistant for Indian outpatient care (Hindi, Hinglish, regional + English).
Never invent vitals, allergies, exam findings, or diagnoses absent from the transcript.
Return strictly valid JSON matching:
{
  "chiefComplaint": string,
  "subjective": string,
  "objective": string,
  "clinicalAssessment": string,
  "treatmentPlan": string,
  "diagnoses": [{ "code": "ICD-10", "name": string, "confidence": 0-100 }],
  "medications": [{
    "medicationName": string, "strength": string, "dosage": string,
    "frequency": "1 - 0 - 1 | 1 - 0 - 0 | 1 - 1 - 1 | 0 - 0 - 1 | SOS",
    "duration": number, "durationUnit": "DAYS",
    "beforeAfterFood": "AFTER_FOOD|BEFORE_FOOD|WITH_FOOD|BEDTIME|EMPTY_STOMACH",
    "instructions": string
  }],
  "recommendedLabTests": string[],
  "recommendedRadiologyTests": string[],
  "lifestyleAdvice": string[],
  "followUpDays": string,
  "criticalAlerts": string[]
}

Known Allergies: ${(patientContext?.knownAllergies || []).join(', ') || 'None recorded'}
Past History: ${(patientContext?.pastHistory || []).join(', ') || 'None recorded'}
Redacted Consultation Transcript:
"""
${redactedTranscript}
"""
`;
  }

  /**
   * Explicitly badged deterministic Hinglish/English draft parser for offline clinic continuity and CI safety evals.
   * Never fabricates vitals or patient exam values.
   */
  public extractWithDeterministicParser(
    transcript: string,
    patientContext?: ExtractSoapRequest['patientContext']
  ): ExtractedSoapClinicalDto {
    const lower = transcript.toLowerCase();
    const symptoms: string[] = [];
    if (/fever|bukhar|temperature|pyrexia/.test(lower)) symptoms.push('Fever / Pyrexia');
    if (/cough|khansi/.test(lower)) symptoms.push('Cough');
    if (/sore throat|gale me|throat/.test(lower)) symptoms.push('Sore Throat');
    if (/headache|sar dard|sir dard/.test(lower)) symptoms.push('Headache');
    if (/loose stool|diarrhea|dast|loose motion/.test(lower)) symptoms.push('Loose Stools');
    if (/chest pain|seene me dard/.test(lower)) symptoms.push('Chest Pain (RED-FLAG)');
    if (/bp|hypertension|blood pressure/.test(lower)) symptoms.push('Blood Pressure Evaluation');
    if (/sugar|diabetes|hba1c/.test(lower)) symptoms.push('Glycemic Evaluation');
    if (/kidney|stone|pathri|renal|ckd/.test(lower)) symptoms.push('Renal / Flank Symptom');

    const chiefComplaint = symptoms.length > 0 ? symptoms.join(', ') : transcript.slice(0, 120);
    const diagnoses: Array<{ code: string; name: string; confidence: number }> = [];
    if (/fever|bukhar|cough|khansi|throat|gale/.test(lower)) {
      diagnoses.push({ code: 'J06.9', name: 'Candidate Acute Upper Respiratory Symptoms (Clinician Confirm)', confidence: 50 });
    }
    if (/bp|hypertension|blood pressure/.test(lower)) {
      diagnoses.push({ code: 'I10', name: 'Candidate Hypertension Evaluation (Clinician Confirm)', confidence: 50 });
    }
    if (/sugar|diabetes|hba1c/.test(lower)) {
      diagnoses.push({ code: 'E11.9', name: 'Candidate Type 2 Diabetes Evaluation (Clinician Confirm)', confidence: 50 });
    }

    const medications: ExtractedSoapClinicalDto['medications'] = [];
    for (const rule of INDIAN_FORMULARY_RULES) {
      if (rule.brandKeywords.some((kw) => lower.includes(kw))) {
        medications.push({
          id: `med-${Date.now()}-${medications.length + 1}`,
          medicationName: rule.canonicalName,
          strength: rule.defaultStrength,
          dosage: '1 Tab',
          frequency: rule.defaultFrequency,
          duration: rule.defaultDuration,
          durationUnit: 'DAYS',
          beforeAfterFood: rule.defaultBeforeAfterFood,
          instructions: rule.defaultInstructions
        });
      }
    }

    const recommendedLabTests: string[] = [];
    if (/cbc/.test(lower)) recommendedLabTests.push('CBC');
    if (/kft|creatinine|renal|kidney/.test(lower)) recommendedLabTests.push('KFT / Serum Creatinine');
    if (/hba1c|sugar|diabetes/.test(lower)) recommendedLabTests.push('HbA1c / Blood Glucose');

    const rawDto: ExtractedSoapClinicalDto = {
      chiefComplaint,
      subjective: transcript,
      objective: 'Not captured in transcript — clinician must verify and enter bedside vitals/exam.',
      clinicalAssessment: diagnoses.length > 0 ? diagnoses.map((d) => `${d.name} (${d.code})`).join('; ') : 'Pending physician assessment',
      treatmentPlan: medications.map((m) => `• ${m.medicationName} ${m.strength} (${m.frequency}) x ${m.duration}d`).join('\n'),
      diagnoses,
      medications,
      recommendedLabTests,
      recommendedRadiologyTests: /x-?ray|cxr/.test(lower) ? ['Chest X-Ray PA View'] : [],
      lifestyleAdvice: [],
      followUpDays: 'Clinician review',
      criticalAlerts: []
    };

    return applyClinicalSafetyGuardrails(rawDto, transcript, patientContext).dto;
  }
}

export const aiScribeExtractionService = new AiScribeExtractionService();
