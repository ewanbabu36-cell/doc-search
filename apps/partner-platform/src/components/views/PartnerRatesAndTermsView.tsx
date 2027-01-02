import React, { useEffect, useState, useCallback } from 'react';
import { Card, Button, Badge } from '@docsearch/ui-kit';
import { apiRequest } from '../../services/api-client.js';

interface FacilityBranch {
  id: string;
  facilityName: string;
  city?: string | null;
  state?: string | null;
  stateCode?: string | null;
  cityTier?: string | null;
  gstin?: string | null;
  defaultCurrency?: string;
  defaultPriceListId?: string | null;
  nablAccredited?: boolean;
  nablCertNumber?: string | null;
  drugLicense20b?: string | null;
  drugLicense21b?: string | null;
  aerbLicenseNumber?: string | null;
  pcpndtRegNumber?: string | null;
  offersUltrasound?: boolean;
}

interface PriceListRow {
  id: string;
  priceListCode: string;
  name: string;
  currency: string;
  payerCategory?: string;
  cityCode?: string | null;
  stateCode?: string | null;
  branchId?: string | null;
  priority?: number;
  multiplierPct?: string | number;
  isDefault?: boolean;
  status: string;
}

interface TermsPolicyRow {
  id: string;
  branchId: string | null;
  policyScope: string;
  title: string;
  activeVersion?: {
    id: string;
    versionNumber: number;
    contentMarkdown: string;
    contentSha256: string;
    rulesJson: Record<string, unknown>;
    publishedAt?: string;
  } | null;
  versions?: Array<{
    id: string;
    versionNumber: number;
    status: string;
    contentSha256: string;
    publishedAt?: string;
  }>;
}

interface QuoteResult {
  priceResolved: boolean;
  pricePending: boolean;
  currency: string;
  unitPrice: number | null;
  baseSubtotal: number;
  surchargeTotal: number;
  surcharges: Array<{ label: string; amount: number }>;
  dpcoCeilingViolated: boolean;
  dpcoCeilingPrice: number | null;
  grandTotal: number | null;
  resolutionSource: string;
  priceListName: string | null;
  termsVersionNumber: number | null;
  termsContentSha256: string | null;
  tax: {
    taxableValue: number;
    gstRatePct: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalTaxAmount: number;
    isInterstate: boolean;
    hsnSacCode: string;
    ruleApplied: string;
  } | null;
  trace: string[];
}

const POLICY_SCOPES = [
  'GLOBAL',
  'OPD',
  'IPD',
  'LAB',
  'PHARMACY',
  'RADIOLOGY',
  'HOME_COLLECTION',
  'TELECONSULT',
  'WHOLESALE'
] as const;

const QUOTE_DOMAINS = [
  'CONSULTATION',
  'LAB',
  'RADIOLOGY',
  'PHARMACY',
  'IPD_BED',
  'COSMETIC',
  'PROCEDURE',
  'GENERAL'
] as const;

export const PartnerRatesAndTermsView: React.FC = () => {
  const [subTab, setSubTab] = useState<'branch-tax' | 'rate-cards' | 'quote-calc' | 'terms'>('branch-tax');
  const [branches, setBranches] = useState<FacilityBranch[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [priceLists, setPriceLists] = useState<PriceListRow[]>([]);
  const [policies, setPolicies] = useState<TermsPolicyRow[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  // Branch Tax/Accreditation Form
  const [taxForm, setTaxForm] = useState<Partial<FacilityBranch>>({});

  // New Price List Form
  const [plName, setPlName] = useState('');
  const [plCityCode, setPlCityCode] = useState('');
  const [plStateCode, setPlStateCode] = useState('');
  const [plPayer, setPlPayer] = useState('SELF_PAY');
  const [plMultiplier, setPlMultiplier] = useState('0');
  const [plDefault, setPlDefault] = useState(false);

  // Clone & Bulk CSV Import State
  const [cloneSourceId, setCloneSourceId] = useState('');
  const [cloneName, setCloneName] = useState('');
  const [cloneCity, setCloneCity] = useState('');
  const [cloneState, setCloneState] = useState('');
  const [cloneMult, setCloneMult] = useState('0');
  const [csvTargetId, setCsvTargetId] = useState('');
  const [csvText, setCsvText] = useState('serviceCode,unitPrice,emergencySurchargePct,nightSurchargePct\n');

  // Live Quote Simulator
  const [quoteDomain, setQuoteDomain] = useState<string>('IPD_BED');
  const [quoteServiceCode, setQuoteServiceCode] = useState('');
  const [quoteUnitPrice, setQuoteUnitPrice] = useState('6500');
  const [quoteQty, setQuoteQty] = useState('1');
  const [quoteBuyerState, setQuoteBuyerState] = useState('27');
  const [quoteIcu, setQuoteIcu] = useState(false);
  const [quoteResult, setQuoteResult] = useState<QuoteResult | null>(null);

  // Versioned T&C Form
  const [tcScope, setTcScope] = useState<string>('GLOBAL');
  const [tcTitle, setTcTitle] = useState('Standard Partner Terms & Conditions');
  const [tcMarkdown, setTcMarkdown] = useState('');
  const [tcCancelMins, setTcCancelMins] = useState('60');
  const [tcRefundPct, setTcRefundPct] = useState('100');
  const [tcFollowUpDays, setTcFollowUpDays] = useState('7');
  const [tcEmergencyPct, setTcEmergencyPct] = useState('0');
  const [tcReturnDays, setTcReturnDays] = useState('7');
  const [tcHomeFee, setTcHomeFee] = useState('0');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [facRes, plRes, tcRes] = await Promise.all([
        apiRequest<FacilityBranch[]>('/api/v1/partner/facilities').catch(() => []),
        apiRequest<PriceListRow[]>('/api/v1/partner/billing/price-lists').catch(() => []),
        apiRequest<TermsPolicyRow[]>('/api/v1/partner/terms-policies').catch(() => [])
      ]);
      const facList = Array.isArray((facRes as any)?.data) ? (facRes as any).data as FacilityBranch[] : (Array.isArray(facRes) ? facRes : []);
      setBranches(facList);
      if (facList.length > 0 && !selectedBranchId) {
        const first = facList[0];
        if (first) {
          setSelectedBranchId(first.id);
          setTaxForm(first);
        }
      }
      const plList = Array.isArray((plRes as any)?.data) ? (plRes as any).data as PriceListRow[] : (Array.isArray(plRes) ? plRes : []);
      const tcList = Array.isArray((tcRes as any)?.data) ? (tcRes as any).data as TermsPolicyRow[] : (Array.isArray(tcRes) ? tcRes : []);
      setPriceLists(plList);
      setPolicies(tcList);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to load partner rate cards and T&C.');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSelectBranch = (id: string) => {
    setSelectedBranchId(id);
    const found = branches.find((b) => b.id === id);
    if (found) setTaxForm(found);
  };

  const handleSaveTaxProfile = async () => {
    if (!selectedBranchId) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest(`/api/v1/partner/facilities/${selectedBranchId}/tax-profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          city: taxForm.city || null,
          state: taxForm.state || null,
          stateCode: taxForm.stateCode || null,
          cityTier: taxForm.cityTier || null,
          gstin: taxForm.gstin || null,
          defaultCurrency: taxForm.defaultCurrency || 'INR',
          defaultPriceListId: taxForm.defaultPriceListId || null,
          nablAccredited: Boolean(taxForm.nablAccredited),
          nablCertNumber: taxForm.nablCertNumber || null,
          drugLicense20b: taxForm.drugLicense20b || null,
          drugLicense21b: taxForm.drugLicense21b || null,
          aerbLicenseNumber: taxForm.aerbLicenseNumber || null,
          pcpndtRegNumber: taxForm.pcpndtRegNumber || null,
          offersUltrasound: Boolean(taxForm.offersUltrasound)
        })
      });
      if (!res.success) {
        setErrorMessage(res.error?.message || 'Failed to save tax profile.');
        return;
      }
      setStatusMessage('Branch GSTIN, city tier & statutory accreditation profile saved to PostgreSQL.');
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save tax profile.');
    }
  };

  const handleCreatePriceList = async () => {
    if (!plName.trim()) {
      setErrorMessage('Enter a rate card name first.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest('/api/v1/partner/billing/price-lists', {
        method: 'POST',
        body: JSON.stringify({
          name: plName.trim(),
          branchId: selectedBranchId || undefined,
          cityCode: plCityCode.trim() || undefined,
          stateCode: plStateCode.trim() || undefined,
          payerCategory: plPayer,
          multiplierPct: Number(plMultiplier) || 0,
          isDefault: plDefault,
          currency: 'INR'
        })
      });
      if (!res.success) {
        setErrorMessage(res.error?.message || 'Failed to create rate card.');
        return;
      }
      setPlName('');
      setStatusMessage('Multi-city rate card created in PostgreSQL.');
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to create rate card.');
    }
  };

  const handleClonePriceList = async () => {
    if (!cloneSourceId || !cloneName.trim()) {
      setErrorMessage('Select a source rate card and enter a new city/branch card name.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ clonedItemsCount: number; multiplierAppliedPct: number }>(
        `/api/v1/partner/billing/rate-cards/price-lists/${cloneSourceId}/clone`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: cloneName.trim(),
            branchId: selectedBranchId || null,
            cityCode: cloneCity.trim() || null,
            stateCode: cloneState.trim() || null,
            multiplierPct: Number(cloneMult) || 0
          })
        }
      );
      if (!res.success) {
        setErrorMessage(res.error?.message || 'Failed to clone rate card.');
        return;
      }
      setCloneName('');
      setStatusMessage(`Cloned ${res.data?.clonedItemsCount ?? 0} item override(s) with ${res.data?.multiplierAppliedPct ?? 0}% adjustment (status: DRAFT pending approval).`);
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to clone rate card.');
    }
  };

  const handleApprovePriceList = async (id: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest(`/api/v1/partner/billing/rate-cards/price-lists/${id}/approve`, {
        method: 'POST'
      });
      if (!res.success) {
        setErrorMessage(res.error?.message || 'Approval denied.');
        return;
      }
      setStatusMessage('Rate card approved & activated with maker-checker timestamp.');
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to approve rate card.');
    }
  };

  const handleImportCsv = async () => {
    if (!csvTargetId || !csvText.trim()) {
      setErrorMessage('Select target rate card and paste CSV rows.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ inserted: number; updated: number; unmatched: string[]; errors: Array<{ row: number; reason: string }> }>(
        `/api/v1/partner/billing/rate-cards/price-lists/${csvTargetId}/import-csv`,
        {
          method: 'POST',
          body: JSON.stringify({
            csvText,
            branchId: selectedBranchId || null
          })
        }
      );
      if (!res.success) {
        setErrorMessage(res.error?.message || 'CSV import failed.');
        return;
      }
      const d = res.data;
      setStatusMessage(
        `CSV import complete: ${d?.inserted ?? 0} inserted, ${d?.updated ?? 0} updated, ${d?.unmatched?.length ?? 0} unmatched (${(d?.unmatched || []).join(', ') || 'none'}), ${d?.errors?.length ?? 0} rejected.`
      );
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'CSV import error.');
    }
  };

  const handleResolveQuote = async () => {
    setErrorMessage(null);
    try {
      const res = await apiRequest<QuoteResult>('/api/v1/partner/billing/rate-cards/resolve-quote', {
        method: 'POST',
        body: JSON.stringify({
          branchId: selectedBranchId || undefined,
          domain: quoteDomain,
          serviceCode: quoteServiceCode.trim() || undefined,
          unitPriceOverride: quoteUnitPrice.trim() !== '' ? Number(quoteUnitPrice) : undefined,
          quantity: Number(quoteQty) || 1,
          buyerState: quoteBuyerState.trim() || undefined,
          isIcuRoom: quoteIcu,
          perDayRoomRate: quoteDomain === 'IPD_BED' && quoteUnitPrice.trim() !== '' ? Number(quoteUnitPrice) : undefined
        })
      });
      if (!res.success || !res.data) {
        setErrorMessage(res.error?.message || 'Failed to resolve live quote.');
        return;
      }
      setQuoteResult(res.data);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to resolve live quote.');
    }
  };

  const handlePublishTerms = async () => {
    if (!tcMarkdown.trim() || tcMarkdown.trim().length < 10) {
      setErrorMessage('Terms & Conditions content must be at least 10 characters.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiRequest<{ version?: { versionNumber: number; contentSha256: string } }>(
        '/api/v1/partner/terms-policies/publish',
        {
          method: 'POST',
          body: JSON.stringify({
            branchId: selectedBranchId || null,
            policyScope: tcScope,
            title: tcTitle.trim() || `${tcScope} Terms`,
            contentMarkdown: tcMarkdown.trim(),
            rulesJson: {
              cancellationCutoffMinutes: Number(tcCancelMins) || 0,
              cancellationRefundPct: Number(tcRefundPct) || 0,
              followUpValidityDays: Number(tcFollowUpDays) || 0,
              emergencySurchargePct: Number(tcEmergencyPct) || 0,
              pharmacyReturnWindowDays: Number(tcReturnDays) || 0,
              labHomeCollectionFee: Number(tcHomeFee) || 0
            }
          })
        }
      );
      if (!res.success) {
        setErrorMessage(res.error?.message || 'Failed to publish T&C version.');
        return;
      }
      const ver = res.data?.version;
      setStatusMessage(
        `Published immutable T&C v${ver?.versionNumber ?? ''} (SHA-256: ${(ver?.contentSha256 || '').slice(0, 12)}...).`
      );
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to publish T&C version.');
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    fontSize: '0.85rem',
    backgroundColor: '#ffffff',
    color: '#0f172a'
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.75rem',
    fontWeight: 600,
    color: '#475569',
    marginBottom: '4px'
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700 }}>
            Multi-City Rate Cards &amp; Versioned Terms &amp; Conditions
          </h2>
          <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#64748b' }}>
            ₹0 SaaS Platform Mode — every partner branch controls its own city-specific tariffs, Indian GSTIN state rules, and immutable SHA-256 T&amp;C.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {branches.length > 0 && (
            <select
              value={selectedBranchId}
              onChange={(e) => handleSelectBranch(e.target.value)}
              style={{ ...inputStyle, width: '240px' }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.facilityName} {b.city ? `(${b.city})` : ''}
                </option>
              ))}
            </select>
          )}
          <Button variant="outline" onClick={loadAll}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {[
          { id: 'branch-tax', label: 'Branch GST & Accreditations' },
          { id: 'rate-cards', label: `City Rate Cards (${priceLists.length})` },
          { id: 'quote-calc', label: 'Live GST / DPCO Quote Tester' },
          { id: 'terms', label: `Versioned T&C (${policies.length})` }
        ].map((t) => (
          <Button
            key={t.id}
            variant={subTab === t.id ? 'primary' : 'outline'}
            onClick={() => setSubTab(t.id as any)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {statusMessage && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0', fontSize: '0.85rem', fontWeight: 600 }}>
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div style={{ padding: '10px 14px', borderRadius: '8px', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontSize: '0.85rem', fontWeight: 600 }}>
          {errorMessage}
        </div>
      )}

      {subTab === 'branch-tax' && (
        <Card>
          {branches.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: '0.875rem', margin: 0 }}>
              No operational facility branches provisioned yet for this partner tenant.
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
              <div>
                <label style={labelStyle}>City</label>
                <input style={inputStyle} value={taxForm.city || ''} onChange={(e) => setTaxForm({ ...taxForm, city: e.target.value })} placeholder="e.g., Patna / Mumbai" />
              </div>
              <div>
                <label style={labelStyle}>State Name</label>
                <input style={inputStyle} value={taxForm.state || ''} onChange={(e) => setTaxForm({ ...taxForm, state: e.target.value })} placeholder="e.g., Bihar / Maharashtra" />
              </div>
              <div>
                <label style={labelStyle}>GST State Code (01-38)</label>
                <input style={inputStyle} value={taxForm.stateCode || ''} onChange={(e) => setTaxForm({ ...taxForm, stateCode: e.target.value })} placeholder="e.g., 10 or 27" maxLength={2} />
              </div>
              <div>
                <label style={labelStyle}>City Tier</label>
                <select style={inputStyle} value={taxForm.cityTier || ''} onChange={(e) => setTaxForm({ ...taxForm, cityTier: e.target.value })}>
                  <option value="">Not Set</option>
                  <option value="METRO">Metro</option>
                  <option value="TIER_1">Tier 1</option>
                  <option value="TIER_2">Tier 2</option>
                  <option value="TIER_3">Tier 3</option>
                  <option value="RURAL">Rural</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Branch GSTIN (15 chars)</label>
                <input style={inputStyle} value={taxForm.gstin || ''} onChange={(e) => setTaxForm({ ...taxForm, gstin: e.target.value.toUpperCase() })} placeholder="27AAAAA0000A1Z5" maxLength={15} />
              </div>
              <div>
                <label style={labelStyle}>Default Rate Card</label>
                <select style={inputStyle} value={taxForm.defaultPriceListId || ''} onChange={(e) => setTaxForm({ ...taxForm, defaultPriceListId: e.target.value || null })}>
                  <option value="">None (Fallback to Tenant Default)</option>
                  {priceLists.map((pl) => (
                    <option key={pl.id} value={pl.id}>{pl.name} ({pl.priceListCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>NABL Cert Number (Pathology)</label>
                <input style={inputStyle} value={taxForm.nablCertNumber || ''} onChange={(e) => setTaxForm({ ...taxForm, nablCertNumber: e.target.value })} placeholder="Only if actually accredited" />
              </div>
              <div>
                <label style={labelStyle}>Drug License Form 20B (Pharmacy)</label>
                <input style={inputStyle} value={taxForm.drugLicense20b || ''} onChange={(e) => setTaxForm({ ...taxForm, drugLicense20b: e.target.value })} />
              </div>
              <div>
                <label style={labelStyle}>Drug License Form 21B (Pharmacy)</label>
                <input style={inputStyle} value={taxForm.drugLicense21b || ''} onChange={(e) => setTaxForm({ ...taxForm, drugLicense21b: e.target.value })} />
              </div>
              <div>
                <label style={labelStyle}>AERB e-LORA License (Radiology)</label>
                <input style={inputStyle} value={taxForm.aerbLicenseNumber || ''} onChange={(e) => setTaxForm({ ...taxForm, aerbLicenseNumber: e.target.value })} />
              </div>
              <div>
                <label style={labelStyle}>PC-PNDT Reg Number (USG)</label>
                <input style={inputStyle} value={taxForm.pcpndtRegNumber || ''} onChange={(e) => setTaxForm({ ...taxForm, pcpndtRegNumber: e.target.value })} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', justifyContent: 'center' }}>
                <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '0.82rem', fontWeight: 600 }}>
                  <input type="checkbox" checked={Boolean(taxForm.nablAccredited)} onChange={(e) => setTaxForm({ ...taxForm, nablAccredited: e.target.checked })} />
                  NABL Accredited Branch
                </label>
                <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '0.82rem', fontWeight: 600 }}>
                  <input type="checkbox" checked={Boolean(taxForm.offersUltrasound)} onChange={(e) => setTaxForm({ ...taxForm, offersUltrasound: e.target.checked })} />
                  Offers Ultrasound (PC-PNDT)
                </label>
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="primary" onClick={handleSaveTaxProfile}>Save Branch Tax &amp; Statutory Profile</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {subTab === 'rate-cards' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Create Unique Partner / City Rate Card</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
              <div>
                <label style={labelStyle}>Rate Card Name</label>
                <input style={inputStyle} value={plName} onChange={(e) => setPlName(e.target.value)} placeholder="e.g., Patna Walk-In 2027" />
              </div>
              <div>
                <label style={labelStyle}>City Code</label>
                <input style={inputStyle} value={plCityCode} onChange={(e) => setPlCityCode(e.target.value)} placeholder="PAT / BOM / DEL" />
              </div>
              <div>
                <label style={labelStyle}>State Code</label>
                <input style={inputStyle} value={plStateCode} onChange={(e) => setPlStateCode(e.target.value)} placeholder="10 / 27 / 07" maxLength={2} />
              </div>
              <div>
                <label style={labelStyle}>Payer Category</label>
                <select style={inputStyle} value={plPayer} onChange={(e) => setPlPayer(e.target.value)}>
                  <option value="SELF_PAY">SELF_PAY (Cash/Walk-in)</option>
                  <option value="CORPORATE_TPA">CORPORATE_TPA</option>
                  <option value="GOVT_PMJAY">GOVT_PMJAY / CGHS</option>
                  <option value="STAFF_CONCESSION">STAFF_CONCESSION</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Base Multiplier %</label>
                <input style={inputStyle} type="number" value={plMultiplier} onChange={(e) => setPlMultiplier(e.target.value)} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, paddingBottom: '8px' }}>
                <input type="checkbox" checked={plDefault} onChange={(e) => setPlDefault(e.target.checked)} />
                Default
              </label>
              <div>
                <Button variant="primary" onClick={handleCreatePriceList}>+ Create Rate Card</Button>
              </div>
            </div>
          </Card>

          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Active Rate Cards</h3>
            {priceLists.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No rate cards configured yet — zero fake defaults are auto-seeded.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                      <th style={{ padding: '8px' }}>Code</th>
                      <th style={{ padding: '8px' }}>Name</th>
                      <th style={{ padding: '8px' }}>Payer</th>
                      <th style={{ padding: '8px' }}>City / State</th>
                      <th style={{ padding: '8px' }}>Multiplier</th>
                      <th style={{ padding: '8px' }}>Status</th>
                      <th style={{ padding: '8px' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceLists.map((pl) => (
                      <tr key={pl.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '8px', fontFamily: 'monospace', fontWeight: 700 }}>{pl.priceListCode}</td>
                        <td style={{ padding: '8px', fontWeight: 600 }}>
                          {pl.name} {pl.isDefault && <Badge variant="primary">DEFAULT</Badge>}
                        </td>
                        <td style={{ padding: '8px' }}>{pl.payerCategory || 'SELF_PAY'}</td>
                        <td style={{ padding: '8px' }}>{pl.cityCode || 'ALL'} / {pl.stateCode || 'ALL'}</td>
                        <td style={{ padding: '8px' }}>{Number(pl.multiplierPct || 0)}%</td>
                        <td style={{ padding: '8px' }}>
                          <Badge variant={pl.status === 'ACTIVE' ? 'success' : 'warning'}>{pl.status}</Badge>
                        </td>
                        <td style={{ padding: '8px' }}>
                          {pl.status !== 'ACTIVE' && (
                            <Button variant="outline" onClick={() => handleApprovePriceList(pl.id)}>
                              Approve &amp; Activate
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Clone HQ Rate Card to Another City / Branch</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
              <div>
                <label style={labelStyle}>Source Rate Card</label>
                <select style={inputStyle} value={cloneSourceId} onChange={(e) => setCloneSourceId(e.target.value)}>
                  <option value="">Select source...</option>
                  {priceLists.map((pl) => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
                </select>
              </div>
              <div>
                <label style={labelStyle}>New Card Name</label>
                <input style={inputStyle} value={cloneName} onChange={(e) => setCloneName(e.target.value)} placeholder="e.g., Delhi Branch Tariff" />
              </div>
              <div>
                <label style={labelStyle}>City Code</label>
                <input style={inputStyle} value={cloneCity} onChange={(e) => setCloneCity(e.target.value)} placeholder="DEL" />
              </div>
              <div>
                <label style={labelStyle}>State Code</label>
                <input style={inputStyle} value={cloneState} onChange={(e) => setCloneState(e.target.value)} placeholder="07" maxLength={2} />
              </div>
              <div>
                <label style={labelStyle}>Multiplier %</label>
                <input style={inputStyle} type="number" value={cloneMult} onChange={(e) => setCloneMult(e.target.value)} />
              </div>
              <Button variant="primary" onClick={handleClonePriceList}>Clone Card</Button>
            </div>
          </Card>

          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Bulk CSV Item Override Import</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr auto', gap: '0.75rem', alignItems: 'start' }}>
              <div>
                <label style={labelStyle}>Target Rate Card</label>
                <select style={inputStyle} value={csvTargetId} onChange={(e) => setCsvTargetId(e.target.value)}>
                  <option value="">Select target...</option>
                  {priceLists.map((pl) => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
                </select>
              </div>
              <div>
                <label style={labelStyle}>CSV (serviceCode,unitPrice,emergencySurchargePct,nightSurchargePct)</label>
                <textarea rows={4} style={{ ...inputStyle, fontFamily: 'monospace' }} value={csvText} onChange={(e) => setCsvText(e.target.value)} />
              </div>
              <div style={{ paddingTop: '20px' }}>
                <Button variant="primary" onClick={handleImportCsv}>Import CSV</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {subTab === 'quote-calc' && (
        <Card>
          <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Live Authoritative Quote &amp; GST Resolver</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
            <div>
              <label style={labelStyle}>Domain</label>
              <select style={inputStyle} value={quoteDomain} onChange={(e) => setQuoteDomain(e.target.value)}>
                {QUOTE_DOMAINS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Service / Test / Drug Code</label>
              <input style={inputStyle} value={quoteServiceCode} onChange={(e) => setQuoteServiceCode(e.target.value)} placeholder="Optional catalog code" />
            </div>
            <div>
              <label style={labelStyle}>Manual Unit Price (₹)</label>
              <input style={inputStyle} type="number" value={quoteUnitPrice} onChange={(e) => setQuoteUnitPrice(e.target.value)} />
            </div>
            <div>
              <label style={labelStyle}>Quantity / Days</label>
              <input style={inputStyle} type="number" value={quoteQty} onChange={(e) => setQuoteQty(e.target.value)} min={1} />
            </div>
            <div>
              <label style={labelStyle}>Buyer / Patient State Code</label>
              <input style={inputStyle} value={quoteBuyerState} onChange={(e) => setQuoteBuyerState(e.target.value)} placeholder="10 (BR) / 27 (MH)" />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 600, paddingBottom: '8px' }}>
              <input type="checkbox" checked={quoteIcu} onChange={(e) => setQuoteIcu(e.target.checked)} />
              ICU/CCU/NICU Exempt
            </label>
            <Button variant="primary" onClick={handleResolveQuote}>Resolve Live Quote</Button>
          </div>

          {quoteResult && (
            <div style={{ marginTop: '1rem', padding: '1rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '0.84rem' }}>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                <Badge variant={quoteResult.priceResolved ? 'success' : 'warning'}>
                  {quoteResult.priceResolved ? 'PRICE RESOLVED' : 'PRICE PENDING'}
                </Badge>
                <Badge variant="neutral">Source: {quoteResult.resolutionSource}</Badge>
                {quoteResult.tax && <Badge variant="primary">{quoteResult.tax.ruleApplied}</Badge>}
                {quoteResult.dpcoCeilingViolated && <Badge variant="danger">DPCO CEILING EXCEEDED (Max ₹{quoteResult.dpcoCeilingPrice})</Badge>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem' }}>
                <div><strong>Base:</strong> ₹{quoteResult.baseSubtotal.toFixed(2)}</div>
                <div><strong>Surcharges:</strong> ₹{quoteResult.surchargeTotal.toFixed(2)}</div>
                <div><strong>CGST:</strong> ₹{(quoteResult.tax?.cgstAmount ?? 0).toFixed(2)}</div>
                <div><strong>SGST:</strong> ₹{(quoteResult.tax?.sgstAmount ?? 0).toFixed(2)}</div>
                <div><strong>IGST:</strong> ₹{(quoteResult.tax?.igstAmount ?? 0).toFixed(2)}</div>
                <div><strong>Grand Total:</strong> {quoteResult.grandTotal !== null ? `₹${quoteResult.grandTotal.toFixed(2)}` : 'Pending Tariff'}</div>
              </div>
              {quoteResult.termsVersionNumber && (
                <div style={{ marginTop: '0.5rem', color: '#475569' }}>
                  Bound T&amp;C: v{quoteResult.termsVersionNumber} (SHA-256: <code>{(quoteResult.termsContentSha256 || '').slice(0, 16)}...</code>)
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {subTab === 'terms' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Publish Immutable Versioned Terms &amp; Conditions</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
              <div>
                <label style={labelStyle}>Policy Scope</label>
                <select style={inputStyle} value={tcScope} onChange={(e) => setTcScope(e.target.value)}>
                  {POLICY_SCOPES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={labelStyle}>Policy Title</label>
                <input style={inputStyle} value={tcTitle} onChange={(e) => setTcTitle(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Cancel Cutoff (mins)</label>
                <input style={inputStyle} type="number" value={tcCancelMins} onChange={(e) => setTcCancelMins(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Cancel Refund %</label>
                <input style={inputStyle} type="number" value={tcRefundPct} onChange={(e) => setTcRefundPct(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Follow-Up Validity (days)</label>
                <input style={inputStyle} type="number" value={tcFollowUpDays} onChange={(e) => setTcFollowUpDays(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Emergency Surcharge %</label>
                <input style={inputStyle} type="number" value={tcEmergencyPct} onChange={(e) => setTcEmergencyPct(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Pharmacy Return Days</label>
                <input style={inputStyle} type="number" value={tcReturnDays} onChange={(e) => setTcReturnDays(e.target.value)} />
              </div>
              <div>
                <label style={labelStyle}>Lab Home Collect Fee (₹)</label>
                <input style={inputStyle} type="number" value={tcHomeFee} onChange={(e) => setTcHomeFee(e.target.value)} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={labelStyle}>Terms &amp; Conditions Text (Markdown — hashed with SHA-256 on publish)</label>
                <textarea
                  rows={5}
                  style={inputStyle}
                  value={tcMarkdown}
                  onChange={(e) => setTcMarkdown(e.target.value)}
                  placeholder="Enter legally binding cancellation, refund, billing, discharge, return, home-collection, NABL/PC-PNDT notices for this city/branch..."
                />
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="primary" onClick={handlePublishTerms}>Publish Immutable Version (SHA-256)</Button>
              </div>
            </div>
          </Card>

          <Card>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Published Policy Versions</h3>
            {policies.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No custom Terms &amp; Conditions published yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {policies.map((pol) => (
                  <div key={pol.id} style={{ padding: '0.75rem', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div>
                        <strong>{pol.title}</strong>{' '}
                        <Badge variant="primary">{pol.policyScope}</Badge>{' '}
                        <Badge variant="neutral">{pol.branchId ? 'Branch Override' : 'Tenant Default'}</Badge>
                      </div>
                      {pol.activeVersion && (
                        <div style={{ fontSize: '0.78rem', fontFamily: 'monospace', color: '#0f766e' }}>
                          v{pol.activeVersion.versionNumber} • SHA-256: {pol.activeVersion.contentSha256.slice(0, 16)}...
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
