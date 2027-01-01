export interface VerifiedRoleProfile {
  roleCategory: 'DOCTOR' | 'PATHOLOGY_LAB' | 'HOSPITAL' | 'PHARMACY' | 'STAFF_OPERATIONS' | 'COMPANY_HQ';
  entityLegalName: string;
  facilityTagline: string;
  officialAddress: string;
  contactPhone: string;
  supportEmail: string;
  website: string;
  gstin: string;
  
  // Doctor Credentials
  doctorName: string;
  doctorDegree: string;
  doctorCouncilName: string;
  doctorRegNo: string;
  doctorSpecialty: string;
  doctorIndemnityNo: string;

  // Lab Credentials
  nablCertificateNo: string;
  pathologistName: string;
  pathologistDegree: string;
  pathologistRegNo: string;
  bmwClearanceNo: string;

  // Hospital Credentials
  hospitalCeaRegNo: string;
  hospitalNabhGrade: string;
  hospitalFireNocNo: string;

  // Pharmacy Credentials
  pharmacyDrugLicense20B: string;
  pharmacyDrugLicense21B: string;
  pharmacistName: string;
  pharmacistRegNo: string;
  pharmacistDegree: string;

  // Bank & Settlement
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;

  // Verification & Trust Badge
  isVerified: boolean;
  sha256Hash: string;
  trustBadgeTitle: string;
}

export const getVerifiedRoleProfile = (): VerifiedRoleProfile => {
  let authUser: any = null;
  let savedSettings: any = null;

  if (typeof window !== 'undefined') {
    try {
      const authStr = localStorage.getItem('docsearch_partner_staff_auth');
      if (authStr) authUser = JSON.parse(authStr);
    } catch {}

    try {
      const userKey = authUser?.email || 'default_user';
      const settingsStr = localStorage.getItem(`docsearch_account_settings_${userKey}`);
      if (settingsStr) savedSettings = JSON.parse(settingsStr);
    } catch {}
  }

  const role = (authUser?.role || '').toUpperCase();
  const org = (authUser?.organizationType || '').toUpperCase();
  const dept = (authUser?.department || '').toUpperCase();
  const email = (authUser?.email || '').toLowerCase();

  let roleCategory: VerifiedRoleProfile['roleCategory'] = 'DOCTOR';
  if (
    role.includes('SUPER_ADMIN') ||
    role.includes('COMPANY') ||
    email.startsWith('founder@') ||
    email.startsWith('hq.') ||
    email.startsWith('superadmin@') ||
    email.startsWith('admin@hq.')
  ) {
    roleCategory = 'COMPANY_HQ';
  } else if (role.includes('PATHOLOGIST') || org === 'PATHOLOGY' || org === 'DIAGNOSTIC_LAB' || dept.includes('PATHOLOGY') || email.includes('tata')) {
    roleCategory = 'PATHOLOGY_LAB';
  } else if (role.includes('PHARMACIST') || org === 'PHARMACY' || dept.includes('PHARMACY')) {
    roleCategory = 'PHARMACY';
  } else if (role.includes('RADIOLOGIST') || org === 'DIAGNOSTIC_CENTRE' || dept.includes('RADIOLOGY')) {
    roleCategory = 'DOCTOR';
  } else if (role.includes('DOCTOR') || role.includes('SURGEON') || role.includes('PHYSICIAN') || role.includes('PEDIATRICIAN') || role.includes('CONSULTANT') || org === 'CLINIC' || org === 'CLINIC_GROUP') {
    roleCategory = 'DOCTOR';
  } else if (role.includes('HOSPITAL_ADMIN') || role.includes('DIRECTOR') || role.includes('ORGANIZATION_ADMIN') || org === 'HOSPITAL' || org === 'HOSPITAL_NETWORK') {
    roleCategory = 'HOSPITAL';
  } else {
    roleCategory = 'STAFF_OPERATIONS';
  }

  const bank = savedSettings?.bank || {};
  const addr = savedSettings?.address || {};
  const cert = savedSettings?.certificates || {};
  const isApproved = savedSettings?.certApprovalStatus === 'APPROVED' || savedSettings?.bankApprovalStatus === 'APPROVED';

  // Base facility defaults (zero fake licenses, registrations, people, or bank accounts)
  const entityLegalName = addr.legalName || authUser?.tenantName || 'Unconfigured Healthcare Facility';
  const officialAddress = addr.addressLine1 ? `${addr.addressLine1}, ${addr.addressLine2 ? addr.addressLine2 + ', ' : ''}${addr.city || ''}, ${addr.state || ''}${addr.pincode ? ' - ' + addr.pincode : ''}`.trim() : '';
  const contactPhone = addr.officialPhone || '';
  const supportEmail = addr.supportEmail || authUser?.email || '';
  const website = addr.website || '';
  const gstin = addr.gstin || '';

  return {
    roleCategory,
    entityLegalName,
    facilityTagline: roleCategory === 'PATHOLOGY_LAB'
      ? 'CLINICAL PATHOLOGY & DIAGNOSTIC LABORATORY'
      : roleCategory === 'HOSPITAL'
      ? 'MULTI-SPECIALTY HEALTHCARE & CLINICAL CARE FACILITY'
      : roleCategory === 'PHARMACY'
      ? 'ALLOPATHIC PHARMACY & DISPENSARY'
      : 'CLINICAL HEALTHCARE CONSULTATION',
    officialAddress,
    contactPhone,
    supportEmail,
    website,
    gstin,

    // Doctor Credentials
    doctorName: authUser?.name || '',
    doctorDegree: cert.doctorDegreeName || '',
    doctorCouncilName: cert.doctorCouncilName || '',
    doctorRegNo: cert.doctorRegNo || '',
    doctorSpecialty: authUser?.roleTitle || '',
    doctorIndemnityNo: cert.doctorIndemnityPolicyNo || '',

    // Lab Credentials
    nablCertificateNo: cert.nablCertificateNo || '',
    pathologistName: '',
    pathologistDegree: '',
    pathologistRegNo: cert.doctorRegNo || '',
    bmwClearanceNo: cert.bmwPollutionAuthNo || '',

    // Hospital Credentials
    hospitalCeaRegNo: cert.hospitalCeaRegNo || '',
    hospitalNabhGrade: cert.hospitalNabhGrade || '',
    hospitalFireNocNo: cert.hospitalFireNocNo || '',

    // Pharmacy Credentials
    pharmacyDrugLicense20B: cert.pharmacyDrugLicense20B || '',
    pharmacyDrugLicense21B: cert.pharmacyDrugLicense21B || '',
    pharmacistName: '',
    pharmacistRegNo: cert.pharmacyCouncilRegNo || '',
    pharmacistDegree: '',

    // Bank & Settlement
    bankName: bank.bankName || '',
    accountHolder: bank.accountHolderName || entityLegalName,
    accountNumber: bank.accountNumber || '',
    ifscCode: bank.ifscCode || '',
    upiId: bank.upiId || '',

    // Verification & Trust
    isVerified: isApproved,
    sha256Hash: cert.sha256Hash || 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    trustBadgeTitle: isApproved
      ? 'KYC APPROVED HEALTHCARE PARTNER'
      : 'SELF-DECLARED PROFILE (VERIFICATION PENDING)'
  };
};
