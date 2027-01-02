function escapePdfText(input: unknown): string {
  return String(input ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildSinglePagePdf(contentLines: string[], pageWidth = 595, pageHeight = 842): Buffer {
  const streamContent = contentLines.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i] || 0).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export interface PcpndtFormFPdfData {
  formSerialNumber: string;
  reportMonth: string;
  facilityName?: string | undefined;
  facilityPcpndtRegNumber: string;
  patientName: string;
  patientAge: number;
  husbandOrFatherName: string;
  patientAddress: string;
  patientPhone?: string | null | undefined;
  childrenLivingMale: number;
  childrenLivingFemale: number;
  lmpDate?: string | null | undefined;
  gestationWeeks?: number | null | undefined;
  referringDoctorName: string;
  referringDoctorRegNo: string;
  sonologistName: string;
  sonologistRegNo: string;
  procedureIndications: string[];
  procedureType: string;
  procedureDate: string;
  resultSummary: string;
  mtpAdvised: boolean;
  patientDeclarationSigned: boolean;
  doctorDeclarationSigned: boolean;
  sexDeterminationProhibitedAck: boolean;
  status: string;
}

export function generatePcpndtFormFPdf(data: PcpndtFormFPdfData): Buffer {
  const margin = 42;
  let y = 790;
  const lines: string[] = [];

  const text = (str: string, x: number, yPos: number, size = 9, bold = false) => {
    lines.push('BT');
    lines.push(`/${bold ? 'F2' : 'F1'} ${size} Tf`);
    lines.push(`1 0 0 1 ${x} ${yPos} Tm`);
    lines.push(`(${escapePdfText(str)}) Tj`);
    lines.push('ET');
  };

  text('FORM F - STATUTORY RECORD UNDER PC-PNDT ACT, 1994 (RULES 1996)', margin, y, 12, true);
  y -= 16;
  text('Maintenance of Record in Respect of Pregnant Women by Genetic Clinic / Ultrasound Centre', margin, y, 8.5, false);
  y -= 14;
  lines.push(`${margin} ${y} m ${595 - margin} ${y} l S`);
  y -= 18;

  text(`Facility: ${data.facilityName || 'Registered Ultrasound Centre'}`, margin, y, 9, true);
  text(`PC-PNDT Reg. No.: ${data.facilityPcpndtRegNumber}`, 335, y, 9, true);
  y -= 15;
  text(`Form Serial No.: ${data.formSerialNumber}`, margin, y, 9, false);
  text(`Report Month: ${data.reportMonth}`, 240, y, 9, false);
  text(`Status: ${data.status}`, 410, y, 9, true);
  y -= 20;

  const row = (label: string, value: string) => {
    text(`${label}: ${value}`, margin, y, 9, false);
    y -= 14;
  };

  text('SECTION A: PATIENT & CLINICAL PARTICULARS', margin, y, 9.5, true);
  y -= 15;
  row('Patient Name', data.patientName);
  row('Age (Years)', String(data.patientAge));
  row('Husband / Father Name', data.husbandOrFatherName);
  row('Address', data.patientAddress.slice(0, 95));
  if (data.patientPhone) row('Contact Phone', data.patientPhone);
  row('Living Children', `Male: ${data.childrenLivingMale} | Female: ${data.childrenLivingFemale}`);
  row('LMP Date / Gestation', `${data.lmpDate || 'N/A'} | ${data.gestationWeeks ?? 'N/A'} Weeks`);
  y -= 8;

  text('SECTION B: REFERRING DOCTOR, SONOLOGIST & PROCEDURE', margin, y, 9.5, true);
  y -= 15;
  row('Referring Doctor', `${data.referringDoctorName} (Reg: ${data.referringDoctorRegNo})`);
  row('Performing Sonologist', `${data.sonologistName} (Reg: ${data.sonologistRegNo})`);
  row('Procedure Type & Date', `${data.procedureType} | Date: ${data.procedureDate}`);
  row('Indications', (data.procedureIndications || []).join('; ') || 'Recorded on file');
  row('Result Summary', data.resultSummary.slice(0, 95));
  row('MTP Advised', data.mtpAdvised ? 'YES' : 'NO');
  y -= 12;

  text('SECTION C: STATUTORY DECLARATIONS (SEX DETERMINATION PROHIBITED)', margin, y, 9.5, true);
  y -= 16;
  text('Declaration: I have neither requested nor will conduct pre-natal sex determination, which is strictly', margin, y, 8.5, false);
  y -= 12;
  text('prohibited and punishable under the PC-PNDT (Prohibition of Sex Selection) Act, 1994.', margin, y, 8.5, false);
  y -= 18;

  text(`Patient Declaration Signed: ${data.patientDeclarationSigned ? 'YES' : 'NO'}`, margin, y, 9, true);
  text(`Doctor Declaration Signed: ${data.doctorDeclarationSigned ? 'YES' : 'NO'}`, 230, y, 9, true);
  text(`Act Ack: ${data.sexDeterminationProhibitedAck ? 'YES' : 'NO'}`, 430, y, 9, true);
  y -= 42;

  lines.push(`${margin} ${y} m ${210} ${y} l S`);
  lines.push(`${350} ${y} m ${553} ${y} l S`);
  y -= 12;
  text('Signature of Pregnant Woman / Thumb Impression', margin, y, 8, false);
  text('Signature & Stamp of Sonologist / Medical Officer', 350, y, 8, false);

  return buildSinglePagePdf(lines);
}

export function generatePcpndtMonthlyRegisterPdf(params: {
  reportMonth: string;
  facilityName?: string | undefined;
  facilityPcpndtRegNumber?: string | null | undefined;
  records: PcpndtFormFPdfData[];
}): Buffer {
  const margin = 36;
  let y = 795;
  const lines: string[] = [];

  const text = (str: string, x: number, yPos: number, size = 8.5, bold = false) => {
    lines.push('BT');
    lines.push(`/${bold ? 'F2' : 'F1'} ${size} Tf`);
    lines.push(`1 0 0 1 ${x} ${yPos} Tm`);
    lines.push(`(${escapePdfText(str)}) Tj`);
    lines.push('ET');
  };

  text(`PC-PNDT MONTHLY FORM F REGISTER - ${params.reportMonth}`, margin, y, 12, true);
  y -= 15;
  text(`Facility: ${params.facilityName || 'Registered Centre'} | Reg No: ${params.facilityPcpndtRegNumber || 'NOT_CONFIGURED'}`, margin, y, 8.5, false);
  y -= 13;
  const mtpCount = params.records.filter((r) => r.mtpAdvised).length;
  const fullySigned = params.records.filter(
    (r) => r.patientDeclarationSigned && r.doctorDeclarationSigned && r.sexDeterminationProhibitedAck
  ).length;
  text(
    `Total Scans: ${params.records.length} | MTP Advised: ${mtpCount} | Fully Signed Declarations: ${fullySigned} | Generated: ${new Date().toISOString().slice(0, 10)}`,
    margin,
    y,
    8.5,
    true
  );
  y -= 10;
  lines.push(`${margin} ${y} m ${595 - margin} ${y} l S`);
  y -= 14;

  text('Serial', margin, y, 7.5, true);
  text('Date', 110, y, 7.5, true);
  text('Patient (Age)', 168, y, 7.5, true);
  text('Ref. Doctor', 285, y, 7.5, true);
  text('Sonologist', 395, y, 7.5, true);
  text('MTP', 495, y, 7.5, true);
  text('Signed', 525, y, 7.5, true);
  y -= 10;
  lines.push(`${margin} ${y} m ${595 - margin} ${y} l S`);
  y -= 13;

  if (params.records.length === 0) {
    text('NIL REPORT: Zero Form F records filed for this month.', margin, y, 9, false);
  } else {
    for (const r of params.records.slice(0, 42)) {
      if (y < 52) break;
      const isSigned = r.patientDeclarationSigned && r.doctorDeclarationSigned && r.sexDeterminationProhibitedAck;
      text(r.formSerialNumber.slice(0, 16), margin, y, 7.2, false);
      text(r.procedureDate, 110, y, 7.2, false);
      text(`${r.patientName} (${r.patientAge}y)`.slice(0, 26), 168, y, 7.2, false);
      text(r.referringDoctorName.slice(0, 22), 285, y, 7.2, false);
      text(r.sonologistName.slice(0, 20), 395, y, 7.2, false);
      text(r.mtpAdvised ? 'Y' : 'N', 495, y, 7.2, false);
      text(isSigned ? 'YES' : 'NO', 525, y, 7.2, !isSigned);
      y -= 12;
    }
  }

  y = 36;
  text('Statutory Submission Notice: Submit signed copy to District Appropriate Authority by the 5th of the following month.', margin, y, 7.5, false);

  return buildSinglePagePdf(lines);
}
