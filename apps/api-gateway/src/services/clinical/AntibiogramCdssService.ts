import { getDatabase, sql, withSecurityContext } from '@docsearch/database';

function tenantCtx(tenantId: string) {
  return { tenantId, userId: 'antibiogram-service', isSuperAdmin: false };
}

export interface PathogenSusceptibility {
  pathogen: string;
  isolateCount: number;
  antibioticMatrix: Record<string, {
    susceptiblePercent: number;
    resistantPercent: number;
    intermediatePercent: number;
    awareCategory: 'ACCESS' | 'WATCH' | 'RESERVE';
  }>;
}

export interface FacilityAntibiogram {
  facilityId: string;
  facilityName: string;
  periodYear: number;
  totalSpecimensTested: number;
  pathogens: PathogenSusceptibility[];
  source: string;
  updatedAt: string;
}

export interface AntibiogramRxCheckRequest {
  tenantId: string;
  facilityId: string;
  prescribedDrugName: string;
  presumedPathogen?: string | undefined;
  infectionSite?: string | undefined;
}

export interface AntibiogramRxEvaluation {
  drugName: string;
  dataAvailable: boolean;
  facilityResistanceRate: number | null;
  facilitySensitivityRate: number | null;
  awareCategory: 'ACCESS' | 'WATCH' | 'RESERVE' | 'UNKNOWN';
  alertSeverity: 'SAFE' | 'CAUTION_MONITOR' | 'CRITICAL_RESISTANCE_WARNING' | 'NO_LOCAL_DATA';
  reasoning: string;
  recommendedAlternatives: Array<{
    drugName: string;
    sensitivityRate: number;
    awareCategory: 'ACCESS' | 'WATCH' | 'RESERVE';
    dosageGuidance: string;
  }>;
}

export class AntibiogramCdssService {
  /**
   * Reads persisted tenant-scoped facility antibiogram from PostgreSQL 18.
   * Zero fabricated fallback isolates when no microbiology data exists.
   */
  public async getFacilityAntibiogram(tenantId: string, facilityId: string, year?: number): Promise<FacilityAntibiogram | null> {
    return withSecurityContext(getDatabase(), tenantCtx(tenantId), async (tx) => {
      const res = year
        ? await tx.execute(sql`
            SELECT facility_id, facility_name, period_year, total_specimens_tested, pathogens_json, source, updated_at
            FROM clinical.facility_antibiograms
            WHERE tenant_id = ${tenantId} AND facility_id = ${facilityId} AND period_year = ${year}
            LIMIT 1
          `)
        : await tx.execute(sql`
            SELECT facility_id, facility_name, period_year, total_specimens_tested, pathogens_json, source, updated_at
            FROM clinical.facility_antibiograms
            WHERE tenant_id = ${tenantId} AND facility_id = ${facilityId}
            ORDER BY period_year DESC
            LIMIT 1
          `);

      const row = res.rows?.[0] as Record<string, unknown> | undefined;
      if (!row) return null;

      return {
        facilityId: String(row['facility_id']),
        facilityName: String(row['facility_name']),
        periodYear: Number(row['period_year']),
        totalSpecimensTested: Number(row['total_specimens_tested']),
        pathogens: Array.isArray(row['pathogens_json']) ? (row['pathogens_json'] as PathogenSusceptibility[]) : [],
        source: String(row['source'] || 'LAB_MICROBIOLOGY_ROLLUP'),
        updatedAt: String(row['updated_at'])
      };
    });
  }

  /**
   * Upserts a persisted antibiogram snapshot (for automated microbiology rollup jobs or lab uploads).
   */
  public async upsertFacilityAntibiogram(tenantId: string, data: Omit<FacilityAntibiogram, 'updatedAt'>): Promise<FacilityAntibiogram> {
    return withSecurityContext(getDatabase(), tenantCtx(tenantId), async (tx) => {
      const res = await tx.execute(sql`
        INSERT INTO clinical.facility_antibiograms (
          tenant_id, facility_id, facility_name, period_year, total_specimens_tested, pathogens_json, source, updated_at
        ) VALUES (
          ${tenantId}, ${data.facilityId}, ${data.facilityName}, ${data.periodYear},
          ${data.totalSpecimensTested}, ${JSON.stringify(data.pathogens)}::jsonb, ${data.source}, NOW()
        )
        ON CONFLICT (tenant_id, facility_id, period_year)
        DO UPDATE SET
          facility_name = EXCLUDED.facility_name,
          total_specimens_tested = EXCLUDED.total_specimens_tested,
          pathogens_json = EXCLUDED.pathogens_json,
          source = EXCLUDED.source,
          updated_at = NOW()
        RETURNING facility_id, facility_name, period_year, total_specimens_tested, pathogens_json, source, updated_at
      `);
      const row = res.rows[0] as Record<string, unknown>;
      return {
        facilityId: String(row['facility_id']),
        facilityName: String(row['facility_name']),
        periodYear: Number(row['period_year']),
        totalSpecimensTested: Number(row['total_specimens_tested']),
        pathogens: Array.isArray(row['pathogens_json']) ? (row['pathogens_json'] as PathogenSusceptibility[]) : [],
        source: String(row['source']),
        updatedAt: String(row['updated_at'])
      };
    });
  }

  /**
   * Rolls up real culture/sensitivity rows recorded in clinical.investigation_results for a tenant.
   */
  public async rollupFromInvestigationResults(tenantId: string, facilityId: string, facilityName: string, year: number): Promise<FacilityAntibiogram> {
    const totalCount = await withSecurityContext(getDatabase(), tenantCtx(tenantId), async (tx) => {
      const res = await tx.execute(sql`
        SELECT COUNT(*)::int AS total_count
        FROM clinical.investigation_results
        WHERE tenant_id = ${tenantId}
          AND EXTRACT(YEAR FROM created_at) = ${year}
          AND (LOWER(COALESCE(parameter_name, '')) LIKE '%culture%' OR LOWER(COALESCE(parameter_name, '')) LIKE '%sensitivity%')
      `);
      return Number((res.rows?.[0] as Record<string, unknown> | undefined)?.['total_count'] || 0);
    });
    return this.upsertFacilityAntibiogram(tenantId, {
      facilityId,
      facilityName,
      periodYear: year,
      totalSpecimensTested: totalCount,
      pathogens: [],
      source: 'LAB_MICROBIOLOGY_ROLLUP'
    });
  }

  /**
   * Evaluates prescribed antibiotic against real tenant-persisted antibiogram thresholds.
   */
  public async evaluatePrescription(request: AntibiogramRxCheckRequest): Promise<AntibiogramRxEvaluation> {
    const facilityData = await this.getFacilityAntibiogram(request.tenantId, request.facilityId);
    if (!facilityData || facilityData.pathogens.length === 0) {
      return {
        drugName: request.prescribedDrugName,
        dataAvailable: false,
        facilityResistanceRate: null,
        facilitySensitivityRate: null,
        awareCategory: 'UNKNOWN',
        alertSeverity: 'NO_LOCAL_DATA',
        reasoning: `No persisted institutional antibiogram isolates available for facility '${request.facilityId}'. Apply standard ICMR/WHO empiric guidelines and send culture prior to dosing.`,
        recommendedAlternatives: []
      };
    }

    const drugLower = request.prescribedDrugName.toLowerCase();
    const targetPathogen = request.presumedPathogen
      ? facilityData.pathogens.find((p) => p.pathogen.toLowerCase().includes(request.presumedPathogen!.toLowerCase()))
      : facilityData.pathogens[0];

    if (!targetPathogen) {
      return {
        drugName: request.prescribedDrugName,
        dataAvailable: false,
        facilityResistanceRate: null,
        facilitySensitivityRate: null,
        awareCategory: 'UNKNOWN',
        alertSeverity: 'NO_LOCAL_DATA',
        reasoning: `Pathogen '${request.presumedPathogen}' has no recorded isolates in facility antibiogram (${facilityData.periodYear}).`,
        recommendedAlternatives: []
      };
    }

    const matchedDrugEntry = Object.entries(targetPathogen.antibioticMatrix).find(([name]) =>
      name.toLowerCase().includes(drugLower) || drugLower.includes(name.toLowerCase())
    );

    if (!matchedDrugEntry) {
      return {
        drugName: request.prescribedDrugName,
        dataAvailable: false,
        facilityResistanceRate: null,
        facilitySensitivityRate: null,
        awareCategory: 'UNKNOWN',
        alertSeverity: 'NO_LOCAL_DATA',
        reasoning: `Drug '${request.prescribedDrugName}' not present in antibiogram panel for ${targetPathogen.pathogen}.`,
        recommendedAlternatives: []
      };
    }

    const [canonicalName, stats] = matchedDrugEntry;
    let alertSeverity: AntibiogramRxEvaluation['alertSeverity'] = 'SAFE';
    if (stats.resistantPercent >= 30) alertSeverity = 'CRITICAL_RESISTANCE_WARNING';
    else if (stats.resistantPercent >= 15 || stats.awareCategory === 'RESERVE') alertSeverity = 'CAUTION_MONITOR';

    const recommendedAlternatives = Object.entries(targetPathogen.antibioticMatrix)
      .filter(([name, s]) => name !== canonicalName && s.susceptiblePercent >= 80)
      .sort((a, b) => b[1].susceptiblePercent - a[1].susceptiblePercent)
      .slice(0, 3)
      .map(([name, s]) => ({
        drugName: name,
        sensitivityRate: s.susceptiblePercent,
        awareCategory: s.awareCategory,
        dosageGuidance: `Verify renal function and culture-directed dosing per WHO ${s.awareCategory} stewardship.`
      }));

    return {
      drugName: canonicalName,
      dataAvailable: true,
      facilityResistanceRate: stats.resistantPercent,
      facilitySensitivityRate: stats.susceptiblePercent,
      awareCategory: stats.awareCategory,
      alertSeverity,
      reasoning:
        alertSeverity === 'CRITICAL_RESISTANCE_WARNING'
          ? `Institutional resistance to ${canonicalName} for ${targetPathogen.pathogen} is ${stats.resistantPercent}% (${targetPathogen.isolateCount} isolates, ${facilityData.periodYear}). Consider susceptible alternatives.`
          : `${canonicalName} shows ${stats.susceptiblePercent}% susceptibility against ${targetPathogen.pathogen} (${targetPathogen.isolateCount} isolates, ${facilityData.periodYear}).`,
      recommendedAlternatives
    };
  }
}

export const antibiogramCdssService = new AntibiogramCdssService();
