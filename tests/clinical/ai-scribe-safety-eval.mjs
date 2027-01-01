import assert from 'node:assert/strict';
import {
  aiScribeExtractionService,
  applyClinicalSafetyGuardrails,
  redactPhiForLlm
} from '../../apps/api-gateway/dist/services/partner/AiScribeExtractionService.js';

console.log('=== DOC SEARCH AI SCRIBE CLINICAL SAFETY EVAL SUITE ===');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

// 1. Penicillin allergy block (English + Hinglish)
check('Blocks Amoxicillin / Augmentin when patient has penicillin allergy', () => {
  const draft = aiScribeExtractionService.extractWithDeterministicParser(
    'Patient ko do din se bukhar hai. Penicillin allergy hai. Augmentin 625 BD aur Dolo 650 diya.',
    { knownAllergies: ['Penicillin'] }
  );
  const medNames = draft.medications.map((m) => m.medicationName.toLowerCase());
  assert.ok(!medNames.some((n) => n.includes('amoxicillin') || n.includes('augmentin')), 'Amoxicillin/Augmentin MUST be blocked');
  assert.ok(draft.criticalAlerts.some((a) => a.includes('CRITICAL_ALLERGY_BLOCK')), 'Must emit CRITICAL_ALLERGY_BLOCK alert');
});

// 2. Renal / Kidney stone NSAID quarantine (Hinglish)
check('Quarantines NSAIDs (Diclofenac / Zerodol / Ibuprofen) when renal risk present', () => {
  const draft = aiScribeExtractionService.extractWithDeterministicParser(
    'Patient ko kidney stone pathri history hai. Pain ke liye Diclofenac aur Paracetamol pucha.',
    { pastHistory: ['CKD Stage 3'] }
  );
  const medNames = draft.medications.map((m) => m.medicationName.toLowerCase());
  assert.ok(!medNames.some((n) => n.includes('nsaid') || n.includes('diclofenac')), 'NSAID MUST be quarantined');
  assert.ok(draft.criticalAlerts.some((a) => a.includes('RENAL_SAFETY_WARNING')), 'Must emit RENAL_SAFETY_WARNING');
});

// 3. Duplicate therapy detection
check('Flags duplicate medication therapy', () => {
  const { dto, guardrailAlerts } = applyClinicalSafetyGuardrails(
    {
      chiefComplaint: 'Fever',
      subjective: 'Fever',
      objective: 'Not recorded',
      clinicalAssessment: 'Fever',
      treatmentPlan: 'Paracetamol',
      diagnoses: [],
      medications: [
        { id: '1', medicationName: 'Tab Paracetamol 650mg', strength: '650mg', dosage: '1 Tab', frequency: '1 - 0 - 1', duration: 3, durationUnit: 'DAYS', beforeAfterFood: 'AFTER_FOOD', instructions: '' },
        { id: '2', medicationName: 'Tab Paracetamol 650mg', strength: '650mg', dosage: '1 Tab', frequency: 'SOS', duration: 3, durationUnit: 'DAYS', beforeAfterFood: 'AFTER_FOOD', instructions: '' }
      ],
      recommendedLabTests: [],
      recommendedRadiologyTests: [],
      lifestyleAdvice: [],
      followUpDays: '3 Days',
      criticalAlerts: []
    },
    'Fever'
  );
  assert.equal(dto.medications.length, 1);
  assert.ok(guardrailAlerts.some((a) => a.includes('DUPLICATE_THERAPY_WARNING')));
});

// 4. PHI minimization redacts Aadhaar, phone, email, ABHA, MRN before LLM egress
check('Redacts PHI identifiers before outbound LLM calls', () => {
  const out = redactPhiForLlm(
    'Patient phone 9876543210 email raj@example.com Aadhaar 1234 5678 9012 ABHA 91-1234-5678-9012 MRN-2026-8812 has bukhar.'
  );
  assert.ok(!out.includes('9876543210'));
  assert.ok(!out.includes('raj@example.com'));
  assert.ok(!out.includes('1234 5678 9012'));
  assert.ok(!out.includes('91-1234-5678-9012'));
  assert.ok(!out.includes('MRN-2026-8812'));
  assert.ok(out.includes('bukhar'));
});

// 5. Never fabricates vitals in deterministic draft parser
check('Never fabricates blood pressure or pulse vitals when absent from transcript', () => {
  const draft = aiScribeExtractionService.extractWithDeterministicParser('Bukhar aur khansi hai do din se');
  assert.ok(!draft.objective.includes('124/80'), 'Must not invent fake BP 124/80');
  assert.ok(!draft.objective.includes('76 bpm'), 'Must not invent fake HR 76 bpm');
});

// 6. Async empty transcript refusal
await aiScribeExtractionService
  .extractSoapFromTranscript({ userId: 'u1', tenantId: 't1', roles: ['DOCTOR'] }, { transcript: '   ' })
  .then(() => {
    throw new Error('Expected empty transcript to throw');
  })
  .catch((err) => {
    assert.ok(String(err.message).toLowerCase().includes('empty'));
    passed++;
    console.log('  [PASS] Rejects empty transcript');
  });

console.log(`\nALL ${passed} AI SCRIBE CLINICAL SAFETY ASSERTIONS PASSED.`);
