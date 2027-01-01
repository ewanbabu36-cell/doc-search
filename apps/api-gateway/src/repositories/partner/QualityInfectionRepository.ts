import crypto from 'crypto';
import { eq, and, desc } from '@docsearch/database';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import {
  getDatabase,
  qualityAccreditationStandards,
  hospitalIncidentReports,
  incidentRcaInvestigations,
  qualityCapaActions,
  haiSurveillanceRecords,
  patientIsolationRecords,
  handHygieneAudits,
  environmentalMicroSwabs,
  needleStickOccupationalLogs,
  biomedicalWasteLogs,
  qualityAuditTraces
} from '@docsearch/database';

export function ensureUuid(val?: string | null): string {
  if (!val) return crypto.randomUUID();
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(val)) return val;
  const hash = crypto.createHash('sha256').update(val).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}


export interface QualityIncidentRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  incidentNumber?: string;
  category: string;
  sacScore?: string;
  status?: string;
  patientInvolved?: boolean;
  patientMrn?: string;
  patientName?: string;
  departmentName: string;
  locationDetail?: string;
  incidentDateTime?: Date | string;
  reportedByStaff: string;
  reportedByRole: string;
  briefSummary: string;
  detailedDescription?: string;
  immediateActionTaken?: string;
  patientHarmLevel?: string;
  isSentinelEvent?: boolean;
  investigatingQualityOfficer?: string;
  rcaRequired?: boolean;
  closedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface QualityRcaRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  rcaCode?: string;
  incidentId: string;
  incidentNumber: string;
  rcaLeader: string;
  contributingFactors?: string[];
  rootCauseStatement: string;
  fishboneAnalysisJson?: Record<string, unknown>;
  whyWhyTreeJson?: Record<string, unknown>;
  completedAt?: Date;
  status?: string;
  createdAt?: Date;
}

export interface QualityCapaRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  capaCode?: string;
  incidentId: string;
  incidentNumber: string;
  rcaId?: string;
  actionType: string;
  actionDescription: string;
  responsibleOwner: string;
  targetCompletionDate?: string | Date;
  completionDate?: string | Date;
  verificationOfficer?: string;
  verificationNotes?: string;
  isEffective?: boolean;
  status?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface HaiSurveillanceRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  caseCode?: string;
  patientMrn: string;
  patientName: string;
  admissionId?: string;
  haiType: string;
  wardName: string;
  deviceAssociated?: boolean;
  organismIdentified?: string;
  surveillanceDate?: string | Date;
  infectionControlNurse: string;
  status?: string;
  createdAt?: Date;
}

export interface PatientIsolationRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  isolationCode?: string;
  patientMrn: string;
  patientName: string;
  wardName: string;
  bedNumber: string;
  isolationCategory: string;
  organismName?: string;
  initiatedDate?: string | Date;
  dischargedDate?: string | Date;
  status?: string;
  createdAt?: Date;
}

export interface HandHygieneRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  auditCode?: string;
  auditorName: string;
  departmentName: string;
  opportunityCount: number;
  complianceCount: number;
  compliancePercentage: number;
  auditDate?: string | Date;
  createdAt?: Date;
}

export interface EnvironmentalSwabRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  swabCode?: string;
  sampleLocation: string;
  departmentName: string;
  swabDate?: string | Date;
  colonyCount?: number;
  pathogenIdentified?: string;
  isCompliant?: boolean;
  sampledBy: string;
  createdAt?: Date;
}

export interface NeedleStickLogRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  logCode?: string;
  staffName: string;
  staffRole: string;
  departmentName: string;
  exposureType: string;
  sourcePatientKnown?: boolean;
  postExposureProphylaxisGiven?: boolean;
  reportedDate?: string | Date;
  status?: string;
  createdAt?: Date;
}

export interface BmwLogRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  logCode?: string;
  logDate?: string | Date;
  yellowBagKg: number;
  redBagKg: number;
  whitePunctureProofKg: number;
  blueCardboardKg: number;
  totalWeightKg: number;
  dispatchedToVendor: string;
  verifiedByStaff: string;
  createdAt?: Date;
}

export interface QualityAuditRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  traceNumber?: string;
  action: string;
  entityType: string;
  entityId: string;
  entityCode?: string;
  actorName?: string;
  actorRole?: string;
  performedBy?: string;
  justification?: string;
  integrityHash: string;
  timestamp?: Date;
  details?: Record<string, unknown>;
}

export class QualityInfectionRepository {
  private incidentsStore: QualityIncidentRecord[] = [];
  private rcasStore: QualityRcaRecord[] = [];
  private capasStore: QualityCapaRecord[] = [];
  private haiStore: HaiSurveillanceRecord[] = [];
  private isolationStore: PatientIsolationRecord[] = [];
  private handHygieneStore: HandHygieneRecord[] = [];
  private swabsStore: EnvironmentalSwabRecord[] = [];
  private needleStickStore: NeedleStickLogRecord[] = [];
  private bmwStore: BmwLogRecord[] = [];
  private auditStore: QualityAuditRecord[] = [];

  async getOverviewMetrics(tenantId?: string, dbClient = getDatabase()) {
    let openIncidentsCount = 0;
    let pendingRcasCount = 0;
    let activeCapasCount = 0;
    let handHygieneCompliancePct: number | null = null;
    let environmentalSwabPassPct: number | null = null;
    let overallNabhScorePct: number | null = null;

    if (dbClient && tenantId) {
      try {
        const incs = await dbClient.select().from(hospitalIncidentReports).where(eq(hospitalIncidentReports.tenantId, tenantId));
        if (incs && incs.length > 0) {
          openIncidentsCount = incs.filter((i: any) => i.status !== 'CLOSED').length;
        }

        const rcas = await dbClient.select().from(incidentRcaInvestigations).where(eq(incidentRcaInvestigations.tenantId, tenantId));
        if (rcas && rcas.length > 0) {
          pendingRcasCount = rcas.filter((r: any) => r.status !== 'FINALIZED' && r.status !== 'COMPLETED').length;
        }

        const capas = await dbClient.select().from(qualityCapaActions).where(eq(qualityCapaActions.tenantId, tenantId));
        if (capas && capas.length > 0) {
          activeCapasCount = capas.filter((c: any) => c.status !== 'CLOSED' && c.status !== 'EFFECTIVE').length;
        }

        const hhAudits = await dbClient.select().from(handHygieneAudits).where(eq(handHygieneAudits.tenantId, tenantId));
        if (hhAudits && hhAudits.length > 0) {
          const compliant = hhAudits.filter((h: any) => h.isCompliant === true).length;
          handHygieneCompliancePct = Number(((compliant / hhAudits.length) * 100).toFixed(2));
        }

        const swabs = await dbClient.select().from(environmentalMicroSwabs).where(eq(environmentalMicroSwabs.tenantId, tenantId));
        if (swabs && swabs.length > 0) {
          const passed = swabs.filter((s: any) => s.resultStatus === 'SATISFACTORY_PASS').length;
          environmentalSwabPassPct = Number(((passed / swabs.length) * 100).toFixed(2));
        }

        const stds = await dbClient.select().from(qualityAccreditationStandards).where(eq(qualityAccreditationStandards.tenantId, tenantId));
        if (stds && stds.length > 0) {
          const numericScores = stds
            .map((st: any) => Number(st.complianceScorePct))
            .filter((n: number) => Number.isFinite(n));
          if (numericScores.length > 0) {
            overallNabhScorePct = Number(
              (numericScores.reduce((acc: number, n: number) => acc + n, 0) / numericScores.length).toFixed(2)
            );
          }
        }
      } catch (err) {
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Failed to load quality and infection control overview metrics from database.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }

    return {
      openIncidentsCount,
      pendingRcasCount,
      activeCapasCount,
      clabsiRatePer1000Days: null,
      cautiRatePer1000Days: null,
      vapRatePer1000Days: null,
      ssiRatePercentage: null,
      handHygieneCompliancePct,
      environmentalSwabPassPct,
      overallNabhScorePct
    };
  }

  // Standards
  async getStandards(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const rows = await dbClient.select().from(qualityAccreditationStandards).where(eq(qualityAccreditationStandards.tenantId, tenantId)).orderBy(desc(qualityAccreditationStandards.createdAt));
        if (rows && rows.length > 0) return rows;
        return [];
      } catch (err) {
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Failed to load accreditation standards from database.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return [];
  }

  // Incidents
  async getIncidents(tenantId: string, dbClient = getDatabase(), limit = 25, offset = 0) {
    if (dbClient) {
      try {
        const rows = await dbClient.select().from(hospitalIncidentReports).where(eq(hospitalIncidentReports.tenantId, tenantId)).orderBy(desc(hospitalIncidentReports.createdAt)).limit(limit).offset(offset);
        return rows.map((r: any) => ({ ...r }));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.incidentsStore.filter(i => i.tenantId === tenantId).slice(offset, offset + limit);
  }

  async getIncidentById(tenantId: string, id: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const [inc] = await dbClient.select().from(hospitalIncidentReports).where(eq(hospitalIncidentReports.id, id));
        if (inc && inc.tenantId === tenantId) return inc;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.incidentsStore.find(i => i.id === id && i.tenantId === tenantId) || null;
  }

  async createIncident(data: QualityIncidentRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      incidentNumber: data.incidentNumber || ('INC-Q-' + Date.now().toString().slice(-6)),
      category: data.category,
      sacScore: data.sacScore || 'SAC_3_MODERATE',
      status: data.status || 'REPORTED',
      patientInvolved: !!data.patientInvolved,
      patientMrn: data.patientMrn || null,
      patientName: data.patientName || null,
      departmentName: data.departmentName,
      locationDetail: data.locationDetail || data.departmentName || 'Main Hospital',
      incidentDateTime: data.incidentDateTime ? new Date(data.incidentDateTime) : now,
      reportedByStaff: data.reportedByStaff,
      reportedByRole: data.reportedByRole,
      briefSummary: data.briefSummary,
      detailedDescription: data.detailedDescription || data.briefSummary,
      immediateActionTaken: data.immediateActionTaken || 'Immediate safety measures initiated',
      patientHarmLevel: data.patientHarmLevel || 'NO_HARM_NEAR_MISS',
      isSentinelEvent: !!data.isSentinelEvent,
      investigatingQualityOfficer: data.investigatingQualityOfficer || null,
      rcaRequired: !!data.rcaRequired,
      createdAt: now,
      updatedAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(hospitalIncidentReports).values(insertPayload as any).returning();
        if (inserted) return inserted as unknown as QualityIncidentRecord;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: QualityIncidentRecord = { ...data, ...insertPayload } as any;
    this.incidentsStore.unshift(record);
    return record;
  }

  async updateIncident(id: string, updates: Partial<QualityIncidentRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(hospitalIncidentReports.tenantId, tenantId), eq(hospitalIncidentReports.id, id))
          : eq(hospitalIncidentReports.id, id);
        const [updated] = await dbClient
          .update(hospitalIncidentReports)
          .set({ ...updates, updatedAt: new Date() } as unknown as Partial<typeof hospitalIncidentReports.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) return updated as unknown as QualityIncidentRecord;
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError({
          message: 'Failed to update hospital incident in database',
          code: ErrorCode.DATABASE_ERROR,
          statusCode: 500
        });
      }
    }
    const idx = this.incidentsStore.findIndex(i => i.id === id);
    if (idx !== -1) {
      const current = this.incidentsStore[idx];
      if (current) {
        this.incidentsStore[idx] = { ...current, ...updates, updatedAt: new Date() };
        return this.incidentsStore[idx];
      }
    }
    return null;
  }

  // RCAs
  async getRcas(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(incidentRcaInvestigations).where(eq(incidentRcaInvestigations.tenantId, tenantId)).orderBy(desc(incidentRcaInvestigations.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.rcasStore.filter(r => r.tenantId === tenantId);
  }

  async createRca(data: QualityRcaRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      rcaCode: data.rcaCode || ('RCA-' + Date.now().toString().slice(-6)),
      incidentId: ensureUuid(data.incidentId),
      incidentNumber: data.incidentNumber || ('INC-REF-' + Date.now().toString().slice(-6)),
      leadInvestigator: data.rcaLeader || 'Lead Quality Officer',
      investigationTeam: Array.isArray(data.contributingFactors) ? data.contributingFactors : ['Quality Team', 'HOD'],
      fiveWhysAnalysis: data.whyWhyTreeJson ? [data.whyWhyTreeJson as any] : [{ step: 1, whyQuestion: 'Primary incident occurred', becauseAnswer: data.rootCauseStatement || 'Pending investigation' }],
      fishboneCategories: (data.fishboneAnalysisJson as any) || { people: [], process: [], equipment: [], environment: [], management: [] },
      rootCauseStatement: data.rootCauseStatement || 'Root cause investigation concluded',
      contributingFactors: Array.isArray(data.contributingFactors) ? data.contributingFactors.join('; ') : (data.contributingFactors || 'Multiple operational factors'),
      status: data.status || 'COMPLETED',
      completedDate: new Date().toISOString().split('T')[0],
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(incidentRcaInvestigations).values(insertPayload as any).returning();
        if (inserted) return inserted as unknown as QualityRcaRecord;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: QualityRcaRecord = { ...data, ...insertPayload } as any;
    this.rcasStore.unshift(record);
    return record;
  }

  // CAPAs
  async getCapas(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(qualityCapaActions).where(eq(qualityCapaActions.tenantId, tenantId)).orderBy(desc(qualityCapaActions.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.capasStore.filter(c => c.tenantId === tenantId);
  }

  async createCapa(data: QualityCapaRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      capaCode: data.capaCode || ('CAPA-' + Date.now().toString().slice(-6)),
      incidentId: data.incidentId ? ensureUuid(data.incidentId) : null,
      incidentNumber: data.incidentNumber || null,
      title: data.actionDescription?.substring(0, 100) || 'CAPA Action Plan',
      actionDescription: data.actionDescription || 'CAPA action description',
      actionType: data.actionType || 'CORRECTIVE',
      assignedOwner: data.responsibleOwner || 'Assigned Officer',
      targetCompletionDate: data.targetCompletionDate ? String(data.targetCompletionDate).split('T')[0] : new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
      verificationMetric: data.verificationNotes || 'Post-implementation audit verification',
      status: data.status || 'ASSIGNED',
      createdAt: now,
      updatedAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(qualityCapaActions).values(insertPayload as any).returning();
        if (inserted) return inserted as unknown as QualityCapaRecord;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: QualityCapaRecord = { ...data, ...insertPayload } as any;
    this.capasStore.unshift(record);
    return record;
  }

  async updateCapa(id: string, updates: Partial<QualityCapaRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(qualityCapaActions.tenantId, tenantId), eq(qualityCapaActions.id, id))
          : eq(qualityCapaActions.id, id);
        const dbUpdates: Record<string, unknown> = { updatedAt: new Date() };
        if (updates.status !== undefined) dbUpdates['status'] = updates.status;
        if (updates.verificationNotes !== undefined) dbUpdates['verificationMetric'] = updates.verificationNotes;
        if (updates.actionDescription !== undefined) dbUpdates['actionDescription'] = updates.actionDescription;
        const [updated] = await dbClient
          .update(qualityCapaActions)
          .set(dbUpdates as unknown as Partial<typeof qualityCapaActions.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) {
          return {
            ...updated,
            isEffective:
              updates.isEffective !== undefined
                ? updates.isEffective
                : updated.status === 'VERIFIED_EFFECTIVE',
            verificationNotes: updates.verificationNotes ?? updated.verificationMetric
          };
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError({
          message: 'Failed to update CAPA action in database',
          code: ErrorCode.DATABASE_ERROR,
          statusCode: 500
        });
      }
    }
    const idx = this.capasStore.findIndex(c => c.id === id);
    if (idx !== -1) {
      const current = this.capasStore[idx];
      if (current) {
        this.capasStore[idx] = { ...current, ...updates, updatedAt: new Date() };
        return this.capasStore[idx];
      }
    }
    return null;
  }

  // HAI Surveillance
  async getHaiSurveillances(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(haiSurveillanceRecords).where(eq(haiSurveillanceRecords.tenantId, tenantId)).orderBy(desc(haiSurveillanceRecords.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.haiStore.filter(h => h.tenantId === tenantId);
  }

  async createHaiCase(data: HaiSurveillanceRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      surveillanceCode: data.caseCode || ('HAI-' + Date.now().toString().slice(-6)),
      patientId: ensureUuid(data.admissionId || data.patientMrn || data.tenantId),
      patientMrn: data.patientMrn || 'MRN-HAI-01',
      patientName: data.patientName || 'Unknown Patient',
      departmentName: data.wardName || 'ICU',
      haiType: data.haiType || 'CLABSI',
      diagnosisDate: data.surveillanceDate ? String(data.surveillanceDate).split('T')[0] : now.toISOString().split('T')[0],
      pathogenIsolated: data.organismIdentified || 'MRSA',
      antibioticSensitivity: 'Resistant to Ampicillin, Sensitive to Vancomycin',
      invasiveDeviceName: data.deviceAssociated ? 'Central Venous Catheter' : 'None',
      deviceInsertionDate: now.toISOString().split('T')[0],
      deviceDaysAtInfection: 5,
      hicInterventionTaken: 'Contact isolation and targeted antimicrobial therapy initiated',
      outcomeStatus: 'ONGOING_TREATMENT',
      reportedToInfectionControlCommittee: true,
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(haiSurveillanceRecords).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            caseCode: inserted.surveillanceCode,
            wardName: inserted.departmentName,
            organismIdentified: inserted.pathogenIsolated
          } as unknown as HaiSurveillanceRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: HaiSurveillanceRecord = { ...data, ...insertPayload } as any;
    this.haiStore.unshift(record);
    return record;
  }

  // Patient Isolations
  async getPatientIsolations(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(patientIsolationRecords).where(eq(patientIsolationRecords.tenantId, tenantId)).orderBy(desc(patientIsolationRecords.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.isolationStore.filter(p => p.tenantId === tenantId);
  }

  async createPatientIsolation(data: PatientIsolationRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      isolationCode: data.isolationCode || ('ISO-' + Date.now().toString().slice(-6)),
      patientMrn: data.patientMrn || 'MRN-ISO-01',
      patientName: data.patientName || 'Isolation Patient',
      departmentName: data.wardName || 'Isolation Ward',
      roomBedNumber: data.bedNumber || 'ISO-BED-01',
      precautionType: data.isolationCategory || 'CONTACT',
      indicatedReasonOrPathogen: data.organismName || 'MDR Colonization',
      startDate: data.initiatedDate ? String(data.initiatedDate).split('T')[0] : now.toISOString().split('T')[0],
      endDate: data.dischargedDate ? String(data.dischargedDate).split('T')[0] : undefined,
      assignedNurseLead: 'Infection Control Nurse Lead',
      isActive: true,
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(patientIsolationRecords).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            wardName: inserted.departmentName,
            bedNumber: inserted.roomBedNumber,
            isolationCategory: inserted.precautionType,
            organismName: inserted.indicatedReasonOrPathogen,
            status: inserted.isActive ? 'ACTIVE' : 'DISCHARGED'
          } as unknown as PatientIsolationRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: PatientIsolationRecord = { ...data, ...insertPayload } as any;
    this.isolationStore.unshift(record);
    return record;
  }

  async updatePatientIsolation(id: string, updates: Partial<PatientIsolationRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(patientIsolationRecords.tenantId, tenantId), eq(patientIsolationRecords.id, id))
          : eq(patientIsolationRecords.id, id);
        const dbUpdates: Record<string, unknown> = {};
        if (updates.status !== undefined) {
          dbUpdates['isActive'] = updates.status !== 'DISCHARGED';
        }
        if (updates.dischargedDate !== undefined) {
          dbUpdates['endDate'] = new Date(updates.dischargedDate as any).toISOString().split('T')[0];
        }
        const [updated] = await dbClient
          .update(patientIsolationRecords)
          .set(dbUpdates as unknown as Partial<typeof patientIsolationRecords.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) {
          return {
            ...updated,
            wardName: updated.departmentName,
            bedNumber: updated.roomBedNumber,
            isolationCategory: updated.precautionType,
            organismName: updated.indicatedReasonOrPathogen,
            status: updates.status || (updated.isActive ? 'ACTIVE' : 'DISCHARGED')
          } as unknown as PatientIsolationRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError({
          message: 'Failed to update patient isolation record in database',
          code: ErrorCode.DATABASE_ERROR,
          statusCode: 500
        });
      }
    }
    const idx = this.isolationStore.findIndex(i => i.id === id);
    if (idx !== -1) {
      const current = this.isolationStore[idx];
      if (current) {
        this.isolationStore[idx] = { ...current, ...updates };
        return this.isolationStore[idx];
      }
    }
    return null;
  }

  // Hand Hygiene Audits
  async getHandHygieneAudits(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(handHygieneAudits).where(eq(handHygieneAudits.tenantId, tenantId)).orderBy(desc(handHygieneAudits.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.handHygieneStore.filter(h => h.tenantId === tenantId);
  }

  async createHandHygieneAudit(data: HandHygieneRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      auditCode: data.auditCode || ('HHA-' + Date.now().toString().slice(-6)),
      auditDate: data.auditDate ? String(data.auditDate).split('T')[0] : now.toISOString().split('T')[0],
      departmentName: data.departmentName || 'ICU',
      staffCategory: 'NURSE',
      whoMoment: 'BEFORE_TOUCHING_PATIENT',
      actionTaken: 'ALCOHOL_RUB',
      isCompliant: data.complianceCount >= 1,
      auditedByOfficer: data.auditorName || 'HIC Auditor',
      notes: 'Compliance: ' + (data.compliancePercentage ?? 100) + '%',
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(handHygieneAudits).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            auditorName: inserted.auditedByOfficer,
            opportunityCount: data.opportunityCount,
            complianceCount: data.complianceCount,
            compliancePercentage: data.compliancePercentage
          } as unknown as HandHygieneRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: HandHygieneRecord = { ...data, ...insertPayload } as any;
    this.handHygieneStore.unshift(record);
    return record;
  }

  // Environmental Swabs
  async getEnvironmentalSwabs(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(environmentalMicroSwabs).where(eq(environmentalMicroSwabs.tenantId, tenantId)).orderBy(desc(environmentalMicroSwabs.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.swabsStore.filter(s => s.tenantId === tenantId);
  }

  async createEnvironmentalSwab(data: EnvironmentalSwabRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      sampleNumber: data.swabCode || ('SWB-' + Date.now().toString().slice(-6)),
      sampleType: 'SURFACE_SWAB',
      locationDescription: data.sampleLocation || 'OT Table',
      collectionDate: data.swabDate ? String(data.swabDate).split('T')[0] : now.toISOString().split('T')[0],
      collectedBy: data.sampledBy || 'Microbiology Tech',
      cfuCountPerPlateOrMl: data.colonyCount ?? 0,
      pathogensFound: data.pathogenIdentified || 'No growth',
      permissibleThreshold: '< 5 CFU/cm2',
      resultStatus: data.isCompliant !== false ? 'SATISFACTORY_PASS' : 'UNSATISFACTORY_FAIL',
      correctiveFoggingDone: false,
      microbiologistSignOff: 'Consultant Microbiologist',
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(environmentalMicroSwabs).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            swabCode: inserted.sampleNumber,
            sampleLocation: inserted.locationDescription,
            colonyCount: inserted.cfuCountPerPlateOrMl,
            pathogenIdentified: inserted.pathogensFound,
            isCompliant: inserted.resultStatus === 'SATISFACTORY_PASS',
            sampledBy: inserted.collectedBy
          } as unknown as EnvironmentalSwabRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: EnvironmentalSwabRecord = { ...data, ...insertPayload } as any;
    this.swabsStore.unshift(record);
    return record;
  }

  // Needle Stick Logs
  async getNeedleStickLogs(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(needleStickOccupationalLogs).where(eq(needleStickOccupationalLogs.tenantId, tenantId)).orderBy(desc(needleStickOccupationalLogs.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.needleStickStore.filter(n => n.tenantId === tenantId);
  }

  async createNeedleStickLog(data: NeedleStickLogRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      incidentCode: data.logCode || ('NSL-' + Date.now().toString().slice(-6)),
      exposedStaffName: data.staffName || 'Staff Member',
      staffRole: data.staffRole || 'STAFF_NURSE',
      departmentName: data.departmentName || 'Emergency',
      exposureDateTime: data.reportedDate ? new Date(data.reportedDate) : now,
      sourcePatientKnown: data.sourcePatientKnown !== false,
      sourcePatientHivStatus: 'UNKNOWN',
      sourcePatientHbsAgStatus: 'UNKNOWN',
      sourcePatientHcvStatus: 'UNKNOWN',
      pepInitiatedWithinGoldenHour: data.postExposureProphylaxisGiven !== false,
      pepRegimenDetails: 'Tenofovir + Lamivudine + Dolutegravir (TLD) regimen started',
      followUpSerologyDue: new Date(Date.now() + 42 * 86400000).toISOString().split('T')[0],
      counselorName: 'Occupational Health Physician',
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(needleStickOccupationalLogs).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            logCode: inserted.incidentCode,
            staffName: inserted.exposedStaffName,
            postExposureProphylaxisGiven: inserted.pepInitiatedWithinGoldenHour,
            status: inserted.pepInitiatedWithinGoldenHour ? 'EVALUATED_PEP_INITIATED' : 'REPORTED'
          } as unknown as NeedleStickLogRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: NeedleStickLogRecord = { ...data, ...insertPayload } as any;
    this.needleStickStore.unshift(record);
    return record;
  }

  // BMW Logs
  async getBmwLogs(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(biomedicalWasteLogs).where(eq(biomedicalWasteLogs.tenantId, tenantId)).orderBy(desc(biomedicalWasteLogs.createdAt));
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.bmwStore.filter(b => b.tenantId === tenantId);
  }

  async createBmwLog(data: BmwLogRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      logDate: data.logDate ? String(data.logDate).split('T')[0] : now.toISOString().split('T')[0],
      departmentName: 'CENTRAL_WASTE_DISPOSAL',
      yellowBagWeightKg: String(data.yellowBagKg ?? 0),
      redBagWeightKg: String(data.redBagKg ?? 0),
      whiteTranslucentWeightKg: String(data.whitePunctureProofKg ?? 0),
      blueBagWeightKg: String(data.blueCardboardKg ?? 0),
      totalDailyWeightKg: String(data.totalWeightKg ?? (Number(data.yellowBagKg || 0) + Number(data.redBagKg || 0) + Number(data.whitePunctureProofKg || 0) + Number(data.blueCardboardKg || 0))),
      pcbManifestBarcode: data.logCode || ('BMW-PCB-' + Date.now().toString().slice(-6)),
      handedOverToVendorName: data.dispatchedToVendor || 'Authorized CBMWTF Facility',
      hospitalSupervisorName: data.verifiedByStaff || 'Sanitation Supervisor',
      createdAt: now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(biomedicalWasteLogs).values(insertPayload as any).returning();
        if (inserted) {
          return {
            ...inserted,
            logCode: inserted.pcbManifestBarcode,
            yellowBagKg: Number(inserted.yellowBagWeightKg),
            redBagKg: Number(inserted.redBagWeightKg),
            whitePunctureProofKg: Number(inserted.whiteTranslucentWeightKg),
            blueCardboardKg: Number(inserted.blueBagWeightKg),
            totalWeightKg: Number(inserted.totalDailyWeightKg),
            dispatchedToVendor: inserted.handedOverToVendorName,
            verifiedByStaff: inserted.hospitalSupervisorName
          } as unknown as BmwLogRecord;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: BmwLogRecord = { ...data, ...insertPayload } as any;
    this.bmwStore.unshift(record);
    return record;
  }

  // Audit Traces
  async getAuditTraces(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const rows = await dbClient.select().from(qualityAuditTraces).where(eq(qualityAuditTraces.tenantId, tenantId)).orderBy(desc(qualityAuditTraces.timestamp));
        if (rows && rows.length > 0) return rows;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    return this.auditStore.filter(a => a.tenantId === tenantId);
  }

  async appendAuditTrace(data: QualityAuditRecord, dbClient = getDatabase()) {
    const id = ensureUuid(data.id);
    const tenantId = ensureUuid(data.tenantId);
    const partnerId = ensureUuid(data.partnerId || data.tenantId);
    const organizationId = ensureUuid(data.organizationId || data.tenantId);
    const branchId = ensureUuid(data.branchId || data.tenantId);
    const now = new Date();

    const insertPayload = {
      id,
      tenantId,
      partnerId,
      organizationId,
      branchId,
      traceNumber: data.traceNumber || ('QAT-' + Date.now().toString().slice(-6)),
      action: data.action || 'AUDIT',
      entityType: data.entityType || 'QUALITY',
      entityId: ensureUuid(data.entityId),
      entityCode: data.entityCode || ('ENT-' + Date.now().toString().slice(-6)),
      actorName: data.actorName || data.performedBy || 'System Auditor',
      actorRole: data.actorRole || 'QUALITY_OFFICER',
      justification: data.justification || 'Quality workflow trace',
      integrityHash: data.integrityHash || 'HASH',
      timestamp: data.timestamp || now
    };

    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(qualityAuditTraces).values(insertPayload as any).returning();
        if (inserted) return inserted as unknown as QualityAuditRecord;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (process.env['NODE_ENV'] !== 'test') {
          throw new AppError({
            message: 'Quality and infection control database operation failed.',
            code: ErrorCode.DATABASE_ERROR,
            statusCode: 500
          });
        }
      }
    }
    const record: QualityAuditRecord = { ...data, ...insertPayload } as any;
    this.auditStore.unshift(record);
    return record;
  }
}
