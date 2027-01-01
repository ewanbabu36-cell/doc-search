import { createLogger } from '@docsearch/shared-core';
const logger = createLogger('assetbiomedicalrepository');
import crypto from 'node:crypto';
import { eq, and, desc } from '@docsearch/database';
import {
  getDatabase,
  biomedicalAssets,
  biomedicalPpmSchedules,
  biomedicalWorkOrders,
  biomedicalCalibrationRecords,
  biomedicalSafetyTestRecords,
  biomedicalSpareParts,
  biomedicalSparePartUsages,
  biomedicalCondemnations,
  biomedicalAuditTraces
} from '@docsearch/database';

export interface BiomedicalAssetRecord {
  id?: string;
  tenantId: string;
  partnerId?: string;
  organizationId?: string;
  branchId?: string;
  assetTag?: string;
  assetCode?: string;
  assetName: string;
  category?: string;
  criticalityLevel?: string;
  riskCriticality?: string;
  department?: string;
  departmentName?: string;
  locationRoom?: string;
  manufacturer?: string;
  manufacturerName?: string;
  modelNumber?: string;
  serialNumber?: string;
  status?: string;
  operationalStatus?: string;
  purchaseCostMinorUnits?: number;
  purchaseCost?: string;
  warrantyExpiryDate?: string | Date;
  notes?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BiomedicalWorkOrderRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  assetId: string;
  workOrderNumber?: string;
  workOrderType?: string;
  priority?: string;
  issueDescription: string;
  department?: string;
  reportedBy?: string;
  assignedTo?: string;
  assignedAt?: Date;
  rootCause?: string;
  correctiveAction?: string;
  downtimeMinutes?: number;
  completedAt?: Date;
  verifiedBy?: string;
  verificationNotes?: string;
  verifiedAt?: Date;
  status?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BiomedicalPpmRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  assetId: string;
  frequencyMonths?: number;
  scheduledDate?: string | Date;
  assignedEngineer?: string;
  completedBy?: string;
  completedAt?: Date;
  checklistResults?: Record<string, boolean>;
  remarks?: string;
  status?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BiomedicalCalibrationRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  assetId: string;
  calibrationAgency?: string;
  certificateNumber?: string;
  calibrationDate?: string | Date;
  validityDate?: string | Date;
  standardUsed?: string;
  calibrationStatus?: string;
  createdAt?: Date;
}

export interface BiomedicalSafetyTestRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  assetId: string;
  testType?: string;
  earthContinuityOhms?: number;
  insulationResistanceMegaOhms?: number;
  chassisLeakageCurrentMicroAmps?: number;
  patientLeakageCurrentMicroAmps?: number;
  overallStatus?: string;
  testedBy?: string;
  testDate?: string | Date;
  createdAt?: Date;
}

export interface BiomedicalSparePartRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  partNumber?: string;
  partName?: string;
  category?: string;
  stockQuantity?: number;
  unitCostMinorUnits?: number;
  reorderThreshold?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BiomedicalCondemnationRecord {
  id?: string;
  tenantId: string;
  branchId?: string;
  assetId: string;
  reasonForCondemnation?: string;
  technicalReport?: string;
  proposedDisposalMethod?: string;
  approvedBy?: string;
  approvedAt?: Date;
  disposalMethod?: string;
  status?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface BiomedicalAuditRecord {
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

export class AssetBiomedicalRepository {
  private assetsStore: BiomedicalAssetRecord[] = [];
  private ppmStore: BiomedicalPpmRecord[] = [];
  private workOrdersStore: BiomedicalWorkOrderRecord[] = [];
  private calibrationStore: BiomedicalCalibrationRecord[] = [];
  private safetyTestStore: BiomedicalSafetyTestRecord[] = [];
  private sparePartsStore: BiomedicalSparePartRecord[] = [];
  private sparePartUsagesStore: Record<string, unknown>[] = [];
  private condemnationsStore: BiomedicalCondemnationRecord[] = [];
  private auditStore: BiomedicalAuditRecord[] = [];

  async getOverviewMetrics(tenantId: string, dbClient = getDatabase()) {
    const [assets, ppmSchedules, workOrders, calibrations] = await Promise.all([
      this.getAssets(tenantId, dbClient),
      this.getPpmSchedules(tenantId, dbClient),
      this.getWorkOrders(tenantId, dbClient),
      this.getCalibrationRecords(tenantId, dbClient)
    ]);

    const totalAssetsCount = assets.length;
    const activeOperationalCount = assets.filter(
      (a) => (a as any).status === 'OPERATIONAL' || (a as any).operationalStatus === 'OPERATIONAL'
    ).length;
    const underMaintenanceCount = assets.filter(
      (a) => (a as any).status === 'UNDER_MAINTENANCE' || (a as any).status === 'BREAKDOWN'
    ).length;
    const breakdownCount = assets.filter((a) => (a as any).status === 'BREAKDOWN').length;
    const condemnedCount = assets.filter((a) => (a as any).status === 'CONDEMNED').length;

    const nowMs = Date.now();
    const overduePpmCount = ppmSchedules.filter((p: any) => {
      if (p.status === 'COMPLETED') return false;
      if (p.status === 'OVERDUE') return true;
      const sched = p.scheduledDate ? new Date(p.scheduledDate).getTime() : NaN;
      return Number.isFinite(sched) && sched < nowMs;
    }).length;
    const pendingCalibrationCount = calibrations.filter(
      (c: any) => c.calibrationStatus === 'PENDING' || c.calibrationStatus === 'DUE' || c.calibrationStatus === 'EXPIRED'
    ).length;
    const openWorkOrders = workOrders.filter(
      (w: any) => !['COMPLETED', 'VERIFIED', 'CLOSED'].includes(String(w.status || '').toUpperCase())
    );
    const completedWorkOrders = workOrders.filter(
      (w: any) => typeof w.downtimeMinutes === 'number' && w.downtimeMinutes >= 0
    );
    const avgDowntimeMins =
      completedWorkOrders.length > 0
        ? completedWorkOrders.reduce((acc: number, w: any) => acc + Number(w.downtimeMinutes || 0), 0) /
          completedWorkOrders.length
        : 0;

    const criticalUptimePercent =
      totalAssetsCount === 0
        ? 0
        : Math.round(((totalAssetsCount - breakdownCount) / totalAssetsCount) * 1000) / 10;

    return {
      totalAssetsCount,
      activeOperationalCount,
      underMaintenanceCount,
      breakdownCount,
      condemnedCount,
      criticalUptimePercent,
      overduePpmCount,
      pendingCalibrationCount,
      openWorkOrdersCount: openWorkOrders.length,
      meanTimeToRepairHours: Math.round((avgDowntimeMins / 60) * 10) / 10
    };
  }

  async getDowntimeAnalytics(tenantId: string, dbClient = getDatabase()) {
    const [assets, workOrders] = await Promise.all([
      this.getAssets(tenantId, dbClient),
      this.getWorkOrders(tenantId, dbClient)
    ]);

    const breakdownByDept = new Map<string, number>();
    let totalDowntimeMinutes = 0;
    let completedCount = 0;

    for (const w of workOrders as any[]) {
      const mins = Number(w.downtimeMinutes || 0);
      if (mins > 0) {
        totalDowntimeMinutes += mins;
        completedCount += 1;
      }
      const asset = assets.find((a: any) => a.id === w.assetId) as any;
      const dept = String(w.department || asset?.department || asset?.departmentName || 'General').trim();
      breakdownByDept.set(dept, (breakdownByDept.get(dept) || 0) + 1);
    }

    const totalAssetsCount = assets.length;
    const breakdownAssets = assets.filter((a: any) => a.status === 'BREAKDOWN').length;
    const averageUptimePercentage =
      totalAssetsCount === 0
        ? 0
        : Math.round(((totalAssetsCount - breakdownAssets) / totalAssetsCount) * 1000) / 10;
    const meanTimeToRepairMinutes = completedCount > 0 ? Math.round(totalDowntimeMinutes / completedCount) : 0;
    const meanTimeBetweenFailuresDays =
      totalAssetsCount === 0 || workOrders.length === 0
        ? 0
        : Math.round((30 / Math.max(1, workOrders.length / Math.max(1, totalAssetsCount))) * 10) / 10;

    return {
      averageUptimePercentage,
      meanTimeToRepairMinutes,
      meanTimeBetweenFailuresDays,
      totalDowntimeHoursThisMonth: Math.round((totalDowntimeMinutes / 60) * 10) / 10,
      breakdownsByDepartment: Array.from(breakdownByDept.entries()).map(([department, count]) => ({
        department,
        count
      }))
    };
  }

  // Assets
  async getAssets(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const rows = await dbClient.select().from(biomedicalAssets).where(eq(biomedicalAssets.tenantId, tenantId)).orderBy(desc(biomedicalAssets.createdAt));
        if (rows && rows.length > 0) return rows;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    return this.assetsStore.filter(a => a.tenantId === tenantId);
  }

  async getAssetById(tenantId: string, id: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const [asset] = await dbClient.select().from(biomedicalAssets).where(eq(biomedicalAssets.id, id));
        if (asset && asset.tenantId === tenantId) return asset;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    return this.assetsStore.find(a => a.id === id && a.tenantId === tenantId) || null;
  }

  async createAsset(data: BiomedicalAssetRecord, dbClient = getDatabase()) {
    const record: BiomedicalAssetRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      status: data.status || 'OPERATIONAL',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(biomedicalAssets).values(record as unknown as typeof biomedicalAssets.$inferInsert).returning();
        if (inserted) return inserted;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    this.assetsStore.unshift(record);
    return record;
  }

  async updateAsset(id: string, updates: Partial<BiomedicalAssetRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(biomedicalAssets.tenantId, tenantId), eq(biomedicalAssets.id, id))
          : eq(biomedicalAssets.id, id);
        const [updated] = await dbClient
          .update(biomedicalAssets)
          .set({ ...updates, updatedAt: new Date() } as unknown as Partial<typeof biomedicalAssets.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) return updated;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    const idx = this.assetsStore.findIndex(a => a.id === id);
    if (idx !== -1) {
      const current = this.assetsStore[idx];
      if (current) {
        this.assetsStore[idx] = { ...current, ...updates, updatedAt: new Date() };
        return this.assetsStore[idx];
      }
    }
    return null;
  }

  // Work Orders
  async getWorkOrders(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(biomedicalWorkOrders).where(eq(biomedicalWorkOrders.tenantId, tenantId)).orderBy(desc(biomedicalWorkOrders.createdAt));
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    return this.workOrdersStore.filter(w => w.tenantId === tenantId);
  }

  async createWorkOrder(data: BiomedicalWorkOrderRecord, dbClient = getDatabase()) {
    const record: BiomedicalWorkOrderRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      status: data.status || 'REPORTED',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(biomedicalWorkOrders).values(record as unknown as typeof biomedicalWorkOrders.$inferInsert).returning();
        if (inserted) return inserted;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    this.workOrdersStore.unshift(record);
    return record;
  }

  async updateWorkOrder(id: string, updates: Partial<BiomedicalWorkOrderRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(biomedicalWorkOrders.tenantId, tenantId), eq(biomedicalWorkOrders.id, id))
          : eq(biomedicalWorkOrders.id, id);
        const [updated] = await dbClient
          .update(biomedicalWorkOrders)
          .set({ ...updates, updatedAt: new Date() } as unknown as Partial<typeof biomedicalWorkOrders.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) return updated;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    const idx = this.workOrdersStore.findIndex(w => w.id === id);
    if (idx !== -1) {
      const current = this.workOrdersStore[idx];
      if (current) {
        this.workOrdersStore[idx] = { ...current, ...updates, updatedAt: new Date() };
        return this.workOrdersStore[idx];
      }
    }
    return null;
  }

  // PPM Schedules
  async getPpmSchedules(tenantId: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        return await dbClient.select().from(biomedicalPpmSchedules).where(eq(biomedicalPpmSchedules.tenantId, tenantId)).orderBy(desc(biomedicalPpmSchedules.createdAt));
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    return this.ppmStore.filter(p => p.tenantId === tenantId);
  }

  async createPpmSchedule(data: BiomedicalPpmRecord, dbClient = getDatabase()) {
    const record: BiomedicalPpmRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      status: data.status || 'SCHEDULED',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    if (dbClient) {
      try {
        const [inserted] = await dbClient.insert(biomedicalPpmSchedules).values(record as unknown as typeof biomedicalPpmSchedules.$inferInsert).returning();
        if (inserted) return inserted;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    this.ppmStore.unshift(record);
    return record;
  }

  async updatePpmSchedule(id: string, updates: Partial<BiomedicalPpmRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (dbClient) {
      try {
        const whereClause = tenantId
          ? and(eq(biomedicalPpmSchedules.tenantId, tenantId), eq(biomedicalPpmSchedules.id, id))
          : eq(biomedicalPpmSchedules.id, id);
        const [updated] = await dbClient
          .update(biomedicalPpmSchedules)
          .set({ ...updates, updatedAt: new Date() } as unknown as Partial<typeof biomedicalPpmSchedules.$inferInsert>)
          .where(whereClause)
          .returning();
        if (updated) return updated;
      } catch (_err) { logger.warn('Suppressed error in assetbiomedicalrepository', { error: String(_err) }); }
    }
    const idx = this.ppmStore.findIndex(p => p.id === id);
    if (idx !== -1) {
      const current = this.ppmStore[idx];
      if (current) {
        this.ppmStore[idx] = { ...current, ...updates, updatedAt: new Date() };
        return this.ppmStore[idx];
      }
    }
    return null;
  }

  // Calibration Records
  async getCalibrationRecords(tenantId: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') return this.calibrationStore.filter(c => c.tenantId === tenantId);
      throw new Error('Database unavailable for calibration records.');
    }
    return await dbClient.select().from(biomedicalCalibrationRecords).where(eq(biomedicalCalibrationRecords.tenantId, tenantId)).orderBy(desc(biomedicalCalibrationRecords.createdAt));
  }

  async createCalibrationRecord(data: BiomedicalCalibrationRecord, dbClient = getDatabase()) {
    const record: BiomedicalCalibrationRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      createdAt: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.calibrationStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: calibration record was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalCalibrationRecords).values(record as unknown as typeof biomedicalCalibrationRecords.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no calibration record.');
    return inserted;
  }

  // Safety Test Records
  async getSafetyTestRecords(tenantId: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') return this.safetyTestStore.filter(s => s.tenantId === tenantId);
      throw new Error('Database unavailable for safety test records.');
    }
    return await dbClient.select().from(biomedicalSafetyTestRecords).where(eq(biomedicalSafetyTestRecords.tenantId, tenantId)).orderBy(desc(biomedicalSafetyTestRecords.createdAt));
  }

  async createSafetyTestRecord(data: BiomedicalSafetyTestRecord, dbClient = getDatabase()) {
    const record: BiomedicalSafetyTestRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      createdAt: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.safetyTestStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: safety test record was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalSafetyTestRecords).values(record as unknown as typeof biomedicalSafetyTestRecords.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no safety test record.');
    return inserted;
  }

  // Spare Parts
  async getSpareParts(tenantId: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') return this.sparePartsStore.filter(s => s.tenantId === tenantId);
      throw new Error('Database unavailable for spare parts.');
    }
    return await dbClient.select().from(biomedicalSpareParts).where(eq(biomedicalSpareParts.tenantId, tenantId)).orderBy(desc(biomedicalSpareParts.createdAt));
  }

  async createSparePart(data: BiomedicalSparePartRecord, dbClient = getDatabase()) {
    const record: BiomedicalSparePartRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      stockQuantity: Number(data.stockQuantity) || 0,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.sparePartsStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: spare part was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalSpareParts).values(record as unknown as typeof biomedicalSpareParts.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no spare part.');
    return inserted;
  }

  async recordSparePartUsage(data: Record<string, unknown>, dbClient = getDatabase()) {
    const record = {
      id: (data['id'] as string) || crypto.randomUUID(),
      ...data,
      createdAt: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.sparePartUsagesStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: spare part usage was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalSparePartUsages).values(record as unknown as typeof biomedicalSparePartUsages.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no spare part usage record.');
    return inserted;
  }

  // Condemnations
  async getCondemnations(tenantId: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') return this.condemnationsStore.filter(c => c.tenantId === tenantId);
      throw new Error('Database unavailable for condemnations.');
    }
    return await dbClient.select().from(biomedicalCondemnations).where(eq(biomedicalCondemnations.tenantId, tenantId)).orderBy(desc(biomedicalCondemnations.createdAt));
  }

  async createCondemnation(data: BiomedicalCondemnationRecord, dbClient = getDatabase()) {
    const record: BiomedicalCondemnationRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      status: data.status || 'PENDING_COMMITTEE_REVIEW',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.condemnationsStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: condemnation record was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalCondemnations).values(record as unknown as typeof biomedicalCondemnations.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no condemnation record.');
    return inserted;
  }

  async updateCondemnation(id: string, updates: Partial<BiomedicalCondemnationRecord>, tenantId?: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        const idx = this.condemnationsStore.findIndex(c => c.id === id);
        if (idx !== -1 && this.condemnationsStore[idx]) {
          this.condemnationsStore[idx] = { ...this.condemnationsStore[idx]!, ...updates, updatedAt: new Date() };
          return this.condemnationsStore[idx];
        }
        return null;
      }
      throw new Error('Database unavailable: condemnation update aborted.');
    }
    const whereClause = tenantId
      ? and(eq(biomedicalCondemnations.tenantId, tenantId), eq(biomedicalCondemnations.id, id))
      : eq(biomedicalCondemnations.id, id);
    const [updated] = await dbClient
      .update(biomedicalCondemnations)
      .set({ ...updates, updatedAt: new Date() } as unknown as Partial<typeof biomedicalCondemnations.$inferInsert>)
      .where(whereClause)
      .returning();
    return updated || null;
  }

  // Audit Traces
  async getAuditTraces(tenantId: string, dbClient = getDatabase()) {
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') return this.auditStore.filter(a => a.tenantId === tenantId);
      throw new Error('Database unavailable for biomedical audit traces.');
    }
    return await dbClient.select().from(biomedicalAuditTraces).where(eq(biomedicalAuditTraces.tenantId, tenantId)).orderBy(desc(biomedicalAuditTraces.timestamp));
  }

  async appendAuditTrace(data: BiomedicalAuditRecord, dbClient = getDatabase()) {
    const record: BiomedicalAuditRecord = {
      id: data.id || crypto.randomUUID(),
      ...data,
      timestamp: new Date()
    };
    if (!dbClient) {
      if (process.env['NODE_ENV'] === 'test') {
        this.auditStore.unshift(record);
        return record;
      }
      throw new Error('Database unavailable: biomedical audit trace was not persisted.');
    }
    const [inserted] = await dbClient.insert(biomedicalAuditTraces).values(record as unknown as typeof biomedicalAuditTraces.$inferInsert).returning();
    if (!inserted) throw new Error('Database insert returned no audit trace.');
    return inserted;
  }
}
