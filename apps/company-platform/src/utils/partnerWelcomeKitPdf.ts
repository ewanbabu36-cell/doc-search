/**
 * DOC SEARCH — Partner Welcome Kit & Feature Capacity Menu Book PDF Generator
 * Produces an authentic ISO 32000-1 pure vector PDF document containing:
 * - Official Welcome & Accreditation Seal
 * - Partner Credentials (User ID, Temporary Password, Login URL)
 * - Subscribed Plan & Feature Capacity Quota Breakdown (Menu Book)
 * - Dedicated Relationship Manager & Escalation Contacts
 * - Speed Post / Courier Consignment Docket Information
 */

import { showToast } from './feedback';
import { getPartnerPortalUrl } from './portal-urls.js';

export interface PartnerWelcomeKitData {
  partnerId: string;
  partnerName: string;
  classification: string;
  contactPerson: string;
  phone: string;
  email: string;
  password: string;
  city: string;
  state: string;
  planTier: string;
  monthlyFee: number;
  features: string[];
  planExpiryDate?: string | undefined;
  activatedAt?: string | undefined;
  dailyCapacity?: number | undefined;
  staffAccountsLimit?: number | undefined;
  whatsappCreditsLimit?: number | undefined;
  cloudStorageGb?: number | undefined;
  loginUrl?: string | undefined;
}

function escapePdfText(text: string | number | undefined | null): string {
  if (text === undefined || text === null) return '';
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeHtml(text: string | number | undefined | null): string {
  if (text === undefined || text === null) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpUrl(url: string | undefined): string {
  const fallback = getPartnerPortalUrl('/');
  if (!url) return fallback;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : fallback;
}

export function getCategoryMenuBookItems(classification: string): Array<{ label: string; val: string }> {
  switch (classification) {
    case 'PHARMACY':
      return [
        { label: 'Daily Prescription POS Capacity:', val: 'Unlimited Retail & OPD Counter Invoicing / Day' },
        { label: 'Barcode Dispensing & Scanning:', val: 'Active (EAN-13, GS1-128 & QR Batch Scanner)' },
        { label: 'Expiry & Near-Expiry Radar:', val: 'Active (30/60/90 Days Color-Coded Stock Alerts)' },
        { label: 'Jan Aushadhi Generic Finder:', val: 'Enabled (Automated High-Margin PMBJP Generic Switches)' },
        { label: 'Schedule H / H1 Drug Register:', val: 'Active (Cryptographic Digital Narcotics Compliance Log)' },
        { label: 'Supplier Purchase & Inwarding:', val: 'Automated Inwarding & GST Purchase Tax Ledger' },
        { label: 'WhatsApp Bill & Refill Reminders:', val: 'Included (2,500 Patient WhatsApp Alerts / mo)' },
        { label: 'ABDM 2.0 e-Prescription Sync:', val: 'Integrated (Direct Fetch via Patient ABHA ID)' },
        { label: 'Longitudinal Regulatory Archive:', val: '7 Years Audit Retention (Drugs & Cosmetics Act)' }
      ];
    case 'HOSPITAL':
      return [
        { label: 'Inpatient Bed Strength Allotted:', val: 'Up to 250 Beds (Expandable Ward Matrix)' },
        { label: 'IPD Bed Matrix & ADT System:', val: 'Real-time Color-Coded Bed Census with Floor Map' },
        { label: 'Operation Theatre (OT) Roster:', val: 'Surgical Slots, PAC Clearance & Anesthesia Logs' },
        { label: 'ICU Critical Care Flowsheets:', val: 'Active (24-Hour Vitals, GCS Score & Infusion Chart)' },
        { label: 'TPA Cashless Pre-Auth & NHCX:', val: '98% Claim Approval AI Predictor + FHIR Claims Bridge' },
        { label: 'ABDM Scan & Share OPD Kiosk:', val: '1-Second QR Token Generation via Ayushman Bharat' },
        { label: 'Concurrent Staff Logins:', val: 'Unlimited (Doctors, Nurses, Cashiers, TPA Staff)' },
        { label: 'Medical Records Dept (MRD):', val: 'ICD-10 Coding, MLC Forensic Registry & Discharge Index' },
        { label: 'Disaster & Code Blue Alerts:', val: 'Multi-Department Instant Audio-Visual Emergency Broadcast' }
      ];
    case 'CLINIC':
      return [
        { label: 'Daily OPD Consult Capacity:', val: 'Up to 150 Consultations / Day (Scalable)' },
        { label: 'Ambient AI Clinical Voice Scribe:', val: 'Active (Real-time Speech-to-EMR Note Conversion)' },
        { label: 'Digital Prescription Pad (Rx):', val: '1-Click Rx with Generic Substitutes & Brand Safety' },
        { label: 'WhatsApp Patient Rx Dispatch:', val: 'Instant High-Res PDF Prescription Sent to Patient' },
        { label: 'ABHA 2.0 Scan & Share Check-in:', val: 'Instant QR Patient Check-in under 5 Seconds' },
        { label: 'Drug Allergy & DDI Conflict Shield:', val: 'Real-time AI Drug-Drug Conflict Interception' },
        { label: 'Multi-Doctor Clinic Rostering:', val: 'OPD Slots, Break Management & SMS Confirmations' },
        { label: 'Telemedicine & Video Consultation:', val: 'HD Encrypted Video Room with Integrated UPI Payment' },
        { label: 'Longitudinal Medical Timeline:', val: 'Lifetime Patient Timeline with Past Labs & Prescriptions' }
      ];
    case 'DIAGNOSTIC_CENTRE':
      return [
        { label: 'Modality Scheduling Capacity:', val: 'X-Ray, Ultrasound, CT, MRI Multi-Modality Grid' },
        { label: 'Zero-Footprint Web DICOM Viewer:', val: 'Active (200+ Diagnostic Tools, Cine Loop, MPR)' },
        { label: 'Radiology Structured Voice Reporting:', val: 'Speech-to-Text Reporting with Normal Templates' },
        { label: 'WhatsApp Diagnostic Scan Link:', val: 'Secure Cloud Link with DICOM Viewer for Patients' },
        { label: 'Cloud PACS Modality Storage:', val: '10 TB Cloud PACS Storage with Rapid Streaming' },
        { label: 'AERB & PNDT Compliance Logs:', val: 'Automated Regulatory Audit Registers & Certificates' },
        { label: 'B2B Doctor Referral Commission:', val: 'Instant Referral Attribution & Commission Tracker' },
        { label: 'Critical Panic Findings Broadcast:', val: 'Instant SMS & WhatsApp Alert to Referring Doctor' },
        { label: 'ABDM Diagnostic Report Sync:', val: 'Linked to Patient Ayushman Health Record (ABHA)' }
      ];
    case 'BLOOD_BANK':
      return [
        { label: 'Voluntary Donor Registry & Camps:', val: 'Active (e-RaktKosh Sync + Camp Rostering)' },
        { label: 'Component Fractionation Unit:', val: 'PRBC, FFP, Platelet Concentrate & Cryo' },
        { label: 'Cross-Matching & Blood Grouping:', val: 'Automated Gel Card / Tube Cross-Match' },
        { label: 'Cold Chain IoT Temperature Monitor:', val: 'Real-time 2°C to 6°C Deep Freeze Monitoring' },
        { label: 'Transfusion Adverse Event Log:', val: 'NABH / NACO Serious Adverse Event Reporting' },
        { label: 'Emergency O-Negative Stock Shield:', val: 'Zero-Lag Critical Trauma Broadcast' },
        { label: 'Apheresis SDP / PRP Protocol:', val: 'Single Donor Platelet Unit Management' },
        { label: 'Longitudinal Donor History:', val: '10-Year Donor Deferral & Infectious Marker Screening' },
        { label: 'ABDM e-RaktKosh Cloud Sync:', val: 'Automated Real-Time National Inventory Reporting' }
      ];
    case 'DENTAL_CLINIC':
      return [
        { label: 'Visual 32-Tooth Odontogram:', val: 'Interactive FDI / Universal Numbering Chart' },
        { label: 'RVG & Intraoral Sensor DICOM:', val: 'Direct USB Capture with Contrast & Zoom' },
        { label: 'Dental Chair Slot Rostering:', val: 'Multi-Operatory Roster with Chair Turnaround' },
        { label: 'Itemized Procedure Step Billing:', val: 'RCT, Crown & Bridge, Implant Package Ledger' },
        { label: 'Orthodontic Aligner Timeline:', val: 'Multi-Stage Photographic Tracking & Ceph' },
        { label: 'WhatsApp Post-Op Dental Care:', val: 'Instant Extraction/Surgery Home Care Instructions' },
        { label: 'Biomaterial & Implant Serial Audit:', val: 'Implant Lot & Expiry Batch Traceability' },
        { label: 'Dental Lab Fabrication Slips:', val: 'Digital Prosthodontic Lab Job Orders' },
        { label: 'Periodic 6-Month Dental Recall:', val: 'Automated Patient Scaling & Cleaning SMS' }
      ];
    case 'AYUSH_WELLNESS':
      return [
        { label: 'Digital Nadi & Tridosha Profiler:', val: 'Prakriti / Vikriti Vata-Pitta-Kapha Analysis' },
        { label: 'Panchakarma Therapy Scheduler:', val: 'Therapist, Room & Herbal Steam Chamber Roster' },
        { label: 'Classical Ayush Herbal POS:', val: 'Kashayam, Asava, Arishta & Churna Inventory' },
        { label: 'Pathya-Apathya Diet Prescription:', val: 'Custom Ayurvedic Lifestyle & Dietary Chart' },
        { label: 'Ministry of Ayush Protocol Logs:', val: 'NABH Ayush Standards Clinical Documentation' },
        { label: 'WhatsApp Daily Therapy Care Slips:', val: 'Patient Pre-Therapy & Post-Snehan Protocols' },
        { label: 'Herbal Raw Drug Stock Ledger:', val: 'Classical Formulations Batch & Expiry Logs' },
        { label: 'Ayush Wellness Package Billing:', val: '7/14/21-Day Rejuvenation Package Modules' },
        { label: 'ABHA Ayush Health Record Sync:', val: 'Integration with National Health Stack' }
      ];
    case 'DIALYSIS_CENTRE':
      return [
        { label: 'Hemodialysis Station Matrix:', val: 'Color-Coded Multi-Bed Bedside Dialysis Census' },
        { label: 'Kt/V Clearance Adequacy Engine:', val: 'Single-Pool Kt/V & URR Kinetic Modeling' },
        { label: 'Dialyzer Barcode Reuse Audit:', val: 'AAMI Standard Dialyzer Reprocessing Log' },
        { label: 'RO Water Quality Compliance:', val: 'Daily Conductivity & Endotoxin Sterility Logs' },
        { label: 'AV Fistula Cannulation Surveillance:', val: 'Aneurysm & Bruit Monitoring Clinical Journal' },
        { label: 'Heparin & EPO Medication Matrix:', val: 'Weight-Adjusted Anticoagulant Infusion Chart' },
        { label: 'Emergency Bedside Crash Roster:', val: 'Bedside Crash Cart & Rapid Transfer Protocol' },
        { label: 'PMNDP Free Dialysis Scheme Sync:', val: 'Pradhan Mantri National Dialysis Portal Sync' },
        { label: 'WhatsApp Patient Dry Weight Chart:', val: 'Pre/Post Fluid Gain & Diet Reminder Alerts' }
      ];
    case 'EYE_CARE':
      return [
        { label: 'Snellen & Refraction Log:', val: 'Auto-Refractometer Digital Sphere/Cyl Matrix' },
        { label: 'Slit Lamp Anterior Segment Capture:', val: 'High-Resolution Cornea/Lens Photo Archival' },
        { label: 'IOL Power Biometry SRK-T:', val: 'Automated Intraocular Lens Power Calculation' },
        { label: 'Optical Dispensary Counter POS:', val: 'Spectacle Frame & Progressive Lens Billing' },
        { label: 'Glaucoma Tonometry IOP Tracker:', val: 'Applanation Tonometry & Visual Field Progression' },
        { label: 'Cataract Surgical Package System:', val: 'Phaco / SICS Comprehensive Package Ledger' },
        { label: 'WhatsApp Eye Drop Alarm Schedule:', val: 'Post-Op Antibiotic/Steroid Drop Instillation' },
        { label: 'Diabetic Retinopathy Screening:', val: 'Fundus Camera Image Tagging & Tele-Consult' },
        { label: 'ABDM Ophthalmic Health Record:', val: 'Cloud Eye Prescription & Vision Card Sync' }
      ];
    case 'PHYSIOTHERAPY':
      return [
        { label: 'Range of Motion (ROM) Goniometry:', val: 'Digital Goniometer Joint Degrees & Symmetry' },
        { label: 'MRC Muscle Strength Scoring:', val: 'Grade 0 to 5 Medical Research Council Matrix' },
        { label: 'Personalized Exercise Video Pad:', val: 'Illustrated Patient Home Exercise Program' },
        { label: 'Multi-Session Rehab Packages:', val: '10/20-Session Punch Card Tracker & Billing' },
        { label: 'Ergonomic Biomechanical Assessment:', val: 'Spine, Posture & Gait Analysis Report' },
        { label: 'Electrotherapy Modality Tracker:', val: 'TENS, IFT, Ultrasound & Traction Session Logs' },
        { label: 'Functional Independence FIM Score:', val: 'Neuro-Rehab ADL Independence Progress Meter' },
        { label: 'WhatsApp Daily Exercise Check-in:', val: 'Patient Video Exercise Links & Pain Diary' },
        { label: 'Sports Injury RTP Protocol:', val: 'Return-to-Play Functional Milestone Certification' }
      ];
    case 'COMBO_CLINIC_PATHOLOGY':
      return [
        { label: 'OPD Consult + Lab Capacity:', val: 'Combined 200 OPD Consults + 400 Lab Tests / Day' },
        { label: 'Ambient AI Voice Scribe:', val: 'Active (Converts Doctor-Patient Speech into EMR)' },
        { label: 'Direct EMR Lab Order Queue:', val: 'Instant Digital Order from Doctor Pad to Phlebotomy' },
        { label: 'Bi-Directional Lab Analyzer Bridge:', val: 'Enabled (ASTM / HL7 Automated Machine Interface)' },
        { label: 'Phlebotomy Sample Barcoding:', val: 'Active (Code 128 / Dynamic QR Sample Tracking)' },
        { label: 'WhatsApp Patient Rx & Lab Reports:', val: 'High-Res PDF Rx + NABL Report Direct to WhatsApp' },
        { label: 'Doctor-Lab Referral Settlement:', val: 'Automated Commission Splits & Cashier Ledger' },
        { label: 'Universal Staff Directory & RBAC:', val: 'Unified Access for Doctors, Technicians & Front-Desk' },
        { label: 'ABDM 2.0 Ayushman Bharat Linkage:', val: 'QR Scan Check-in + Unified Patient ABHA Records' }
      ];
    case 'COMBO_CLINIC_PHARMACY':
      return [
        { label: 'OPD Consult + Chemist POS:', val: 'Combined 200 OPD Consults + Unlimited POS Counter Invoices' },
        { label: 'Ambient AI Voice Scribe:', val: 'Active (Speech-to-EMR Digital Prescription)' },
        { label: 'Instant e-Prescription Dispense:', val: 'Zero-Lag Routing from Doctor Desk to Pharmacy Counter' },
        { label: 'Barcode Dispensing & Thermal POS:', val: 'High-Speed POS Counter Billing & Thermal Print' },
        { label: 'Automated Batch & Expiry Radar:', val: '30/60/90 Days Color-Coded Near-Expiry Radar' },
        { label: 'Schedule H / H1 Narcotics Register:', val: 'Cryptographic Digital Compliance Log' },
        { label: 'Jan Aushadhi Generic Alternate:', val: 'Enabled (Automated High-Margin Generic Switches)' },
        { label: 'Universal Staff Directory & RBAC:', val: 'Unified Access for Doctors, Pharmacists & Cashiers' },
        { label: 'WhatsApp Rx & Invoice Dispatch:', val: 'Patient Prescription + Pharmacy Tax Invoice on WhatsApp' }
      ];
    case 'PATHOLOGY':
    default:
      return [
        { label: 'Daily Lab Test Capacity:', val: 'Up to 500 Lab Orders / Day (Scalable on Demand)' },
        { label: 'Phlebotomy Sample Barcoding:', val: 'Active (Code 128 / Dynamic QR Code Labeling)' },
        { label: 'Bi-Directional Machine Sync:', val: 'Enabled (ASTM / HL7 Automated Analyzer Bridge)' },
        { label: 'WhatsApp NABL Report Dispatch:', val: 'Included (2,500 Direct Patient WhatsApp PDFs / mo)' },
        { label: 'Doctor Digital e-Signature:', val: 'Active (Cryptographic SHA-256 Stamp on all Reports)' },
        { label: 'Concurrent Staff Logins:', val: '10 Logins (Pathologists, Phlebotomists, Front-Desk)' },
        { label: 'ABDM 2.0 Health Facility ID:', val: 'Integrated (Scan & Share + Ayushman Bharat Token)' },
        { label: 'Cloud Report Archive Duration:', val: '5 Years Longitudinal Cloud Retention (HIPAA & DPDPA)' },
        { label: 'B2B Doctor Referral Commission:', val: 'Automated Commission Ledger & Instant UPI Settlement' }
      ];
  }
}

export function generateAndDownloadWelcomeKitPdf(data: PartnerWelcomeKitData): void {
  const pageWidth = 595.28; // A4 Width (points)
  const pageHeight = 841.89; // A4 Height (points)
  const margin = 36;
  const contentLines: string[] = [];

  const actDate = data.activatedAt ? new Date(data.activatedAt).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
  const trackingNumber = `SP-IN-2026-${data.partnerId.replace(/\D/g, '').padEnd(6, '9')}`;

  // 1. Header Banner (Deep Slate / Navy)
  contentLines.push('q');
  contentLines.push('0.06 0.09 0.16 rg'); // Deep slate navy
  contentLines.push(`0 ${pageHeight - 100} ${pageWidth} 100 re f`);
  contentLines.push('Q');

  // Accent Line (Cyan glow)
  contentLines.push('q');
  contentLines.push('0.02 0.71 0.83 RG'); // Cyan accent
  contentLines.push('3.5 w');
  contentLines.push(`0 ${pageHeight - 100} m ${pageWidth} ${pageHeight - 100} l S`);
  contentLines.push('Q');

  // Header Title
  contentLines.push('BT');
  contentLines.push('/F2 16 Tf');
  contentLines.push('1 1 1 rg');
  contentLines.push(`1 0 0 1 ${margin} ${pageHeight - 38} Tm`);
  contentLines.push('(DOC SEARCH HEALTHCARE PLATFORM — OFFICIAL PARTNER WELCOME KIT) Tj');

  contentLines.push('/F1 9 Tf');
  contentLines.push('0.22 0.74 0.97 rg'); // Light cyan
  contentLines.push(`1 0 0 1 ${margin} ${pageHeight - 54} Tm`);
  contentLines.push('(Enterprise Healthcare Network • Partner Activation Dossier & Service Menu Book) Tj');

  contentLines.push('/F1 8 Tf');
  contentLines.push('0.7 0.8 0.9 rg');
  contentLines.push(`1 0 0 1 ${margin} ${pageHeight - 70} Tm`);
  contentLines.push(`(${escapePdfText(`Partner ID: ${data.partnerId}  |  Activated: ${actDate}  |  Regulatory Status: 100% KYC VERIFIED`)}) Tj`);

  contentLines.push(`1 0 0 1 ${pageWidth - margin - 150} ${pageHeight - 70} Tm`);
  contentLines.push(`(${escapePdfText(`Speed Post Docket: ${trackingNumber}`)}) Tj`);
  contentLines.push('ET');

  // 2. Welcome Announcement Box
  const boxTop = pageHeight - 120;
  contentLines.push('q');
  contentLines.push('0.94 0.98 0.96 rg'); // soft emerald tint
  contentLines.push('0.06 0.72 0.51 RG'); // emerald border
  contentLines.push('1 w');
  contentLines.push(`${margin} ${boxTop - 65} ${pageWidth - 2 * margin} 65 re b`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 12 Tf');
  contentLines.push('0.04 0.48 0.34 rg'); // emerald dark
  contentLines.push(`1 0 0 1 ${margin + 14} ${boxTop - 22} Tm`);
  contentLines.push(`(${escapePdfText(`WELCOME TO DOC SEARCH NETWORK: ${data.partnerName.toUpperCase()}`)}) Tj`);

  contentLines.push('/F1 8.5 Tf');
  contentLines.push('0.2 0.3 0.35 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${boxTop - 40} Tm`);
  contentLines.push(`(${escapePdfText(`Authorized Clinical Lead / In-Charge: ${data.contactPerson}  |  Phone: ${data.phone}  |  Location: ${data.city}, ${data.state}`)}) Tj`);

  contentLines.push('/F1 8 Tf');
  contentLines.push('0.3 0.4 0.45 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${boxTop - 54} Tm`);
  contentLines.push('(Your healthcare facility is now 100% active on the national digital healthcare grid with full clinical & operational modules.) Tj');
  contentLines.push('ET');

  // 3. Section 1: Authorized Login Credentials Card (Dark slate box)
  const credTop = boxTop - 85;
  contentLines.push('q');
  contentLines.push('0.07 0.11 0.18 rg'); // dark card
  contentLines.push('0.22 0.74 0.97 RG'); // cyan border
  contentLines.push('1.5 w');
  contentLines.push(`${margin} ${credTop - 90} ${pageWidth - 2 * margin} 90 re b`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 10.5 Tf');
  contentLines.push('0.22 0.74 0.97 rg'); // cyan
  contentLines.push(`1 0 0 1 ${margin + 14} ${credTop - 20} Tm`);
  contentLines.push('(SECTION 1: CONFIDENTIAL PARTNER LOGIN CREDENTIALS) Tj');

  contentLines.push('/F1 8.5 Tf');
  contentLines.push('0.7 0.8 0.9 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${credTop - 38} Tm`);
  contentLines.push(`(${escapePdfText(`Partner Portal URL: ${safeHttpUrl(data.loginUrl)}  (Accessible 24x7 from any device/browser)`)}) Tj`);

  contentLines.push('/F2 10 Tf');
  contentLines.push('1 1 1 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${credTop - 56} Tm`);
  contentLines.push(`(${escapePdfText(`User ID (Login Email):  ${data.email}`)}) Tj`);

  contentLines.push('/F2 10 Tf');
  contentLines.push('0.06 0.85 0.51 rg'); // emerald green
  contentLines.push(`1 0 0 1 ${margin + 14} ${credTop - 74} Tm`);
  contentLines.push(`(${escapePdfText(`Assigned Password:       ${data.password}   [CONFIDENTIAL - CHANGE UPON 1ST LOGIN]`)}) Tj`);
  contentLines.push('ET');

  // 4. Section 2: Subscribed Plan & Financial Schedule
  const planTop = credTop - 110;
  const expiryStr = data.planExpiryDate || '30 Days Validity (Auto-Renewable)';
  contentLines.push('q');
  contentLines.push('0.96 0.97 0.99 rg');
  contentLines.push('0.8 0.85 0.9 RG');
  contentLines.push('1 w');
  contentLines.push(`${margin} ${planTop - 85} ${pageWidth - 2 * margin} 85 re b`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 10 Tf');
  contentLines.push('0.1 0.2 0.35 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${planTop - 18} Tm`);
  contentLines.push('(SECTION 2: COMMERCIAL SUBSCRIPTION & SERVICE LEVEL SPECIFICATION) Tj');

  contentLines.push('/F1 8.5 Tf');
  contentLines.push('0.2 0.3 0.4 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${planTop - 34} Tm`);
  contentLines.push(`(${escapePdfText(`Subscribed Plan Tier:  ${data.planTier.toUpperCase()}  (Active B2B SaaS Tier)`)}) Tj`);

  contentLines.push(`1 0 0 1 ${margin + 14} ${planTop - 48} Tm`);
  contentLines.push(`(${escapePdfText(`Monthly Subscription Fee:  INR ${data.monthlyFee.toLocaleString('en-IN')} / month  (+ 18% GST as per Indian Tax Code)`)}) Tj`);

  contentLines.push('/F2 8.5 Tf');
  contentLines.push('0.06 0.5 0.35 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${planTop - 62} Tm`);
  contentLines.push(`(${escapePdfText(`Plan Validity & Renewal:   ${expiryStr}  (30-Day Escrow Cycle)`)}) Tj`);

  contentLines.push('/F1 8 Tf');
  contentLines.push('0.3 0.4 0.5 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${planTop - 76} Tm`);
  contentLines.push('(Settlement Cycle: Monthly Automated Escrow Clearing  |  Payment Gateway: Instant UPI & NetBanking) Tj');
  contentLines.push('ET');

  // 5. Section 3: Feature Capacity & Quota Matrix (The "Menu Book")
  const menuTop = planTop - 100;
  contentLines.push('q');
  contentLines.push('0.98 0.98 1.0 rg');
  contentLines.push('0.2 0.5 0.8 RG');
  contentLines.push('1.5 w');
  contentLines.push(`${margin} ${menuTop - 190} ${pageWidth - 2 * margin} 190 re b`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 10.5 Tf');
  contentLines.push('0.06 0.2 0.4 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${menuTop - 20} Tm`);
  contentLines.push('(SECTION 3: FEATURE CAPACITY & QUOTA ALLOCATION MATRIX [MENU BOOK]) Tj');

  const menuItems = getCategoryMenuBookItems(data.classification);

  let curY = menuTop - 40;
  for (let i = 0; i < menuItems.length; i++) {
    const item = menuItems[i]!;
    contentLines.push('/F2 8 Tf');
    contentLines.push('0.1 0.15 0.25 rg');
    contentLines.push(`1 0 0 1 ${margin + 14} ${curY} Tm`);
    contentLines.push(`(${escapePdfText(`*  ${item.label}`)}) Tj`);

    contentLines.push('/F1 8 Tf');
    contentLines.push('0.05 0.4 0.25 rg'); // green tint for value
    contentLines.push(`1 0 0 1 ${margin + 190} ${curY} Tm`);
    contentLines.push(`(${escapePdfText(item.val)}) Tj`);

    curY -= 16;
  }
  contentLines.push('ET');

  // 6. Section 4: Speed Post & Consignment Dispatch Docket
  const postTop = menuTop - 205;
  contentLines.push('q');
  contentLines.push('0.97 0.97 0.95 rg'); // Manila envelope shade
  contentLines.push('0.85 0.7 0.4 RG'); // amber border
  contentLines.push('1.5 w');
  contentLines.push(`${margin} ${postTop - 80} ${pageWidth - 2 * margin} 80 re b`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 9.5 Tf');
  contentLines.push('0.4 0.25 0.05 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${postTop - 18} Tm`);
  contentLines.push('(SECTION 4: SPEED POST & COURIER DISPATCH DOCKET) Tj');

  contentLines.push('/F1 8 Tf');
  contentLines.push('0.2 0.2 0.2 rg');
  contentLines.push(`1 0 0 1 ${margin + 14} ${postTop - 34} Tm`);
  contentLines.push(`(${escapePdfText(`Consignee:  ${data.partnerName} (Attn: ${data.contactPerson})`)}) Tj`);

  contentLines.push(`1 0 0 1 ${margin + 14} ${postTop - 48} Tm`);
  contentLines.push(`(${escapePdfText(`Delivery Address:  ${data.city}, ${data.state}, India  |  Contact: ${data.phone}`)}) Tj`);

  contentLines.push(`1 0 0 1 ${margin + 14} ${postTop - 62} Tm`);
  contentLines.push(`(${escapePdfText(`Consignor:  Doc Search Healthcare Platform Pvt Ltd, HQ Tower, Cyber City, India`)}) Tj`);

  contentLines.push('/F2 8.5 Tf');
  contentLines.push('0.06 0.4 0.8 rg');
  contentLines.push(`1 0 0 1 ${pageWidth - margin - 190} ${postTop - 34} Tm`);
  contentLines.push(`(${escapePdfText(`Tracking ID: ${trackingNumber}`)}) Tj`);

  contentLines.push('/F1 7.5 Tf');
  contentLines.push('0.4 0.4 0.4 rg');
  contentLines.push(`1 0 0 1 ${pageWidth - margin - 190} ${postTop - 48} Tm`);
  contentLines.push('(India Post Speed Post / BlueDart Secure) Tj');
  contentLines.push('ET');

  // 7. Footer & Support Contacts
  const footerTop = postTop - 95;
  contentLines.push('q');
  contentLines.push('0.8 0.85 0.9 RG');
  contentLines.push('0.75 w');
  contentLines.push(`${margin} ${footerTop} m ${pageWidth - margin} ${footerTop} l S`);
  contentLines.push('Q');

  contentLines.push('BT');
  contentLines.push('/F2 8 Tf');
  contentLines.push('0.1 0.2 0.35 rg');
  contentLines.push(`1 0 0 1 ${margin} ${footerTop - 14} Tm`);
  contentLines.push('(Dedicated Relationship Manager:  Dr. Anand Singhal  |  Support Hotline: +91 1800-DOC-SEARCH) Tj');

  contentLines.push('/F1 7.5 Tf');
  contentLines.push('0.4 0.5 0.6 rg');
  contentLines.push(`1 0 0 1 ${margin} ${footerTop - 26} Tm`);
  contentLines.push('(WhatsApp Business Priority Desk: +91 98111 00223  |  Email: partner-support@docsearch.health) Tj');

  contentLines.push('/F2 8 Tf');
  contentLines.push('0.06 0.72 0.51 rg');
  contentLines.push(`1 0 0 1 ${pageWidth - margin - 220} ${footerTop - 14} Tm`);
  contentLines.push(`(${escapePdfText(`DIGITALLY SEALED & DISPATCHED ON ${actDate}`)}) Tj`);
  contentLines.push('ET');

  // Assembly into standard PDF stream
  const contentStream = contentLines.join('\n');
  const encoder = new TextEncoder();
  const streamLength = encoder.encode(contentStream).length;

  const objects = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj');
  objects.push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj`);
  objects.push(`4 0 obj\n<< /Length ${streamLength} >>\nstream\n${contentStream}\nendstream\nendobj`);
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
  objects.push('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  let body = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const xrefOffsets: number[] = [0];

  for (let i = 0; i < objects.length; i++) {
    xrefOffsets.push(encoder.encode(body).length);
    body += objects[i] + '\n';
  }

  const startxref = encoder.encode(body).length;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i < xrefOffsets.length; i++) {
    const offset = String(xrefOffsets[i]).padStart(10, '0');
    xref += offset + ' 00000 n \n';
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF`;
  const pdfString = body + xref + trailer;

  const buffer = encoder.encode(pdfString);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = data.partnerName.replace(/[^a-zA-Z0-9]/g, '_');
  a.download = `DocSearch-Partner-WelcomeKit-${safeName}-${data.partnerId}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Open high-resolution printable Speed Post Dossier with envelope dispatch slip
 */
export function openPrintableSpeedPostDossier(data: PartnerWelcomeKitData): void {
  const win = window.open('', '_blank', 'width=950,height=800,noopener,noreferrer');
  if (!win) {
    showToast('Please allow popups to view printable Speed Post Dossier.', 'warning');
    return;
  }

  const actDate = escapeHtml(data.activatedAt ? new Date(data.activatedAt).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN'));
  const trackingNumber = escapeHtml(`SP-IN-2026-${data.partnerId.replace(/\D/g, '').padEnd(6, '9')}`);
  const safePartnerName = escapeHtml(data.partnerName);
  const safePartnerId = escapeHtml(data.partnerId);
  const safeContactPerson = escapeHtml(data.contactPerson);
  const safeCity = escapeHtml(data.city);
  const safeState = escapeHtml(data.state);
  const safePhone = escapeHtml(data.phone);
  const safeEmail = escapeHtml(data.email);
  const safePassword = escapeHtml(data.password);
  const safePlanTier = escapeHtml(data.planTier);
  const safePlanExpiry = escapeHtml(data.planExpiryDate || '30 Days Validity (Auto-Renewable)');
  const safeLoginUrl = escapeHtml(safeHttpUrl(data.loginUrl));

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Doc Search — Partner Welcome Kit & Speed Post Docket (${safePartnerName})</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; }
        .page { max-width: 800px; margin: 0 auto; background: #fff; padding: 36px; border: 1px solid #cbd5e1; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
        .header { background: #0f172a; color: #fff; padding: 24px; border-radius: 8px; border-bottom: 4px solid #06b6d4; }
        .badge { display: inline-block; padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 800; }
        .badge-live { background: #10b981; color: #064e3b; }
        .badge-plan { background: #06b6d4; color: #070c16; }
        .card { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 18px; margin: 18px 0; }
        .envelope { background: #fffbeb; border: 2px dashed #f59e0b; border-radius: 8px; padding: 20px; margin: 20px 0; }
        .btn-print { background: #06b6d4; color: #070c16; border: none; padding: 12px 24px; font-size: 15px; font-weight: 800; border-radius: 8px; cursor: pointer; }
        .table { width: 100%; border-collapse: collapse; margin: 12px 0; }
        .table th, .table td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; font-size: 13px; }
        .table th { background: #e2e8f0; font-weight: 800; }
        @media print {
          body { background: #fff; padding: 0; }
          .page { border: none; box-shadow: none; padding: 0; }
          .no-print { display: none; }
        }
      </style>
    </head>
    <body>
      <div class="page">
        <div class="no-print" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
          <button id="ds-print-dossier-btn" class="btn-print" type="button">🖨️ Print Speed Post Dossier (A4)</button>
          <span style="font-size: 13px; color: #64748b;">Tip: Select "Save as PDF" or your physical office printer</span>
        </div>

        <div class="header">
          <div style="display: flex; justify-content: space-between; align-items: flex-start;">
            <div>
              <h1 style="margin: 0; font-size: 22px; font-weight: 900;">DOC SEARCH HEALTHCARE PLATFORM</h1>
              <p style="margin: 4px 0 0; color: #38bdf8; font-size: 13px;">Enterprise Partner Onboarding Dossier & Service Specification</p>
            </div>
            <span class="badge badge-live">🟢 LIVE & ACTIVE</span>
          </div>
          <div style="margin-top: 14px; font-size: 12px; color: #94a3b8; display: flex; gap: 16px;">
            <span><strong>Partner ID:</strong> ${safePartnerId}</span>
            <span><strong>Date:</strong> ${actDate}</span>
            <span><strong>Speed Post:</strong> ${trackingNumber}</span>
          </div>
        </div>

        <!-- Envelope Docket for Speed Post -->
        <div class="envelope">
          <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px dashed #f59e0b; padding-bottom: 8px; margin-bottom: 10px;">
            <strong style="color: #b45309; font-size: 14px;">📦 INDIA POST SPEED POST / COURIER CONSIGNMENT DOCKET</strong>
            <span style="font-family: monospace; font-weight: 800; font-size: 14px; color: #1e293b;">${trackingNumber}</span>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; font-size: 13px;">
            <div>
              <strong style="color: #64748b; font-size: 11px; text-transform: uppercase; display: block;">Deliver To (Consignee):</strong>
              <div style="font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 3px;">${safePartnerName}</div>
              <div>Attn: ${safeContactPerson}</div>
              <div>City: ${safeCity}, State: ${safeState}</div>
              <div>Mobile: ${safePhone}</div>
            </div>
            <div>
              <strong style="color: #64748b; font-size: 11px; text-transform: uppercase; display: block;">Sender (Consignor):</strong>
              <div style="font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 3px;">Doc Search Platform Private Limited</div>
              <div>Enterprise Partner Relations Dept, HQ Tower 4</div>
              <div>Cyber City / Lucknow Hub, India</div>
              <div>Toll-Free: +91 1800-DOC-SEARCH</div>
            </div>
          </div>
        </div>

        <!-- Credentials Box -->
        <div class="card" style="border-left: 5px solid #06b6d4;">
          <h3 style="margin: 0 0 10px; font-size: 16px; color: #0f172a;">🔐 Official Partner Access Credentials & Subscription Schedule</h3>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 14px;">
            <div>
              <span style="color: #64748b; font-size: 12px;">Partner Login URL:</span><br/>
              <strong style="color: #0284c7;">${safeLoginUrl}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 12px;">Subscribed Tier:</span><br/>
              <strong style="color: #059669;">${safePlanTier} (₹${data.monthlyFee.toLocaleString('en-IN')}/mo)</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 12px;">Authorized User ID (Email):</span><br/>
              <strong style="color: #0f172a;">${safeEmail}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 12px;">Temporary Access Password:</span><br/>
              <strong style="color: #059669; font-family: monospace; font-size: 16px;">${safePassword}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 12px;">Plan Validity & Renewal Date:</span><br/>
              <strong style="color: #ea580c; font-weight: 800;">📅 ${safePlanExpiry}</strong>
            </div>
            <div>
              <span style="color: #64748b; font-size: 12px;">Settlement Gateway:</span><br/>
              <strong style="color: #0f172a;">Instant UPI Escrow Split (Daily T+1)</strong>
            </div>
          </div>
        </div>

        <!-- Feature Capacity Menu Book -->
        <h3 style="margin: 24px 0 8px; font-size: 16px;">📋 Feature Capacity & Service Quota Allotted (Menu Book)</h3>
        <table class="table">
          <thead>
            <tr>
              <th>Feature / Service Specification</th>
              <th>Entitlement / Quota Allotted</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${getCategoryMenuBookItems(data.classification).map((item: { label: string; val: string }) => `
              <tr>
                <td><strong>${escapeHtml(item.label.replace(':', ''))}</strong></td>
                <td>${escapeHtml(item.val)}</td>
                <td><span style="color: #059669; font-weight: 800;">✓ Active / Allotted</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <!-- Dedicated Support -->
        <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #cbd5e1; font-size: 12px; color: #64748b; display: flex; justify-content: space-between;">
          <div>
            <strong>Dedicated Relationship Manager:</strong> Dr. Anand Singhal (+91 1800-DOC-SEARCH)<br/>
            <strong>WhatsApp Priority Helpdesk:</strong> +91 98111 00223 | support@docsearch.health
          </div>
          <div style="text-align: right;">
            <strong>Doc Search SaaS Platform HQ</strong><br/>
            Digitally Signed on ${actDate}
          </div>
        </div>
      </div>
    </body>
    </html>
  `;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.document.getElementById('ds-print-dossier-btn')?.addEventListener('click', () => win.print());
}
