import React, { useState } from 'react';

interface Props {
  reportNumber?: string;
  onClose?: () => void;
}

export const PublicReportVerificationView: React.FC<Props> = ({
  reportNumber = 'REP-WALK-89410',
  onClose
}) => {
  const [reportIdInput] = useState(reportNumber);

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: '#070C16',
      color: '#F8FAFC',
      fontFamily: 'Inter, system-ui, sans-serif',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px'
    }}>
      <div style={{
        width: '100%',
        maxWidth: '640px',
        backgroundColor: '#0F172A',
        borderRadius: '16px',
        border: '1.5px solid rgba(16, 185, 129, 0.4)',
        boxShadow: '0 25px 70px rgba(0,0,0,0.85)',
        overflow: 'hidden'
      }}>
        
        {/* Verification Status Header */}
        <div style={{
          backgroundColor: '#064E3B',
          padding: '20px 24px',
          borderBottom: '1px solid #10B981',
          display: 'flex',
          alignItems: 'center',
          gap: '14px'
        }}>
          <div style={{
            backgroundColor: '#F59E0B',
            borderRadius: '50%',
            width: '44px',
            height: '44px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.4rem',
            color: '#0F172A'
          }}>
            !
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#FDE68A', fontWeight: 900 }}>
              REPORT VERIFICATION PREVIEW (NOT CONNECTED TO LIVE API)
            </h2>
            <span style={{ fontSize: '0.75rem', color: '#FEF3C7' }}>
              Static UI preview — do NOT rely on this screen to verify clinical authenticity of any lab report
            </span>
          </div>
        </div>

        {/* Body Details */}
        <div data-preview-only="true" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          
          {/* Lab Information Card */}
          <div style={{ backgroundColor: '#1E293B', padding: '14px 18px', borderRadius: '10px', border: '1px solid rgba(245,158,11,0.4)' }}>
            <div style={{ fontSize: '0.7rem', color: '#FDE68A', fontWeight: 700, textTransform: 'uppercase' }}>
              VERIFICATION STATUS: UNVERIFIED PREVIEW
            </div>
            <strong style={{ fontSize: '1.05rem', color: '#38BDF8', display: 'block', marginTop: '2px' }}>
              Live Laboratory Registry Lookup Required
            </strong>
            <div style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '4px' }}>
              Connect this portal to the signed report verification endpoint to validate issuing lab accreditation, pathologist signature, and SHA-256 hash.
            </div>
            <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: '2px' }}>
              No external NABL/ABDM certificate lookup executed.
            </div>
          </div>

          {/* Report & Patient Details Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.8rem' }}>
            <div style={{ backgroundColor: '#1E293B', padding: '12px 16px', borderRadius: '8px' }}>
              <div style={{ color: '#94A3B8', fontSize: '0.7rem' }}>Requested Report Number:</div>
              <strong style={{ color: '#F8FAFC', fontFamily: 'monospace' }}>{reportIdInput || 'Not Provided'}</strong>
            </div>

            <div style={{ backgroundColor: '#1E293B', padding: '12px 16px', borderRadius: '8px' }}>
              <div style={{ color: '#94A3B8', fontSize: '0.7rem' }}>Verification Status:</div>
              <strong style={{ color: '#FBBF24' }}>UNVERIFIED (PREVIEW MODE)</strong>
            </div>

            <div style={{ backgroundColor: '#1E293B', padding: '12px 16px', borderRadius: '8px' }}>
              <div style={{ color: '#94A3B8', fontSize: '0.7rem' }}>Patient Name (Masked):</div>
              <strong style={{ color: '#94A3B8' }}>Not Loaded</strong>
            </div>

            <div style={{ backgroundColor: '#1E293B', padding: '12px 16px', borderRadius: '8px' }}>
              <div style={{ color: '#94A3B8', fontSize: '0.7rem' }}>UHID / MRN:</div>
              <strong style={{ color: '#94A3B8', fontFamily: 'monospace' }}>Not Loaded</strong>
            </div>
          </div>

          {/* Test & Sign-off Details */}
          <div style={{ backgroundColor: '#0B1120', padding: '14px 18px', borderRadius: '10px', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: '0.7rem', color: '#94A3B8' }}>Investigation:</span>
                <strong style={{ fontSize: '0.9rem', color: '#F8FAFC', display: 'block' }}>
                  No live report payload retrieved
                </strong>
              </div>
              <span style={{ backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#FDE68A', padding: '4px 10px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 800 }}>
                Pending Backend Verification
              </span>
            </div>

            <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: '10px', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem' }}>
              <div>
                <span style={{ color: '#94A3B8' }}>Authorized Signatory:</span>
                <strong style={{ color: '#94A3B8', display: 'block' }}>Not Verified</strong>
                <span style={{ fontSize: '0.68rem', color: '#64748B' }}>Requires live digital signature check</span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ color: '#94A3B8' }}>Digital Timestamp:</span>
                <div style={{ color: '#CBD5E1', fontFamily: 'monospace', fontSize: '0.72rem' }}>
                  {new Date().toISOString()}
                </div>
              </div>
            </div>
          </div>

          {/* Cryptographic SHA-256 Tamper Seal */}
          <div style={{ backgroundColor: '#020617', padding: '12px 16px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ fontSize: '0.68rem', color: '#64748B', fontWeight: 700 }}>
              SHA-256 CRYPTOGRAPHIC INTEGRITY DIGEST:
            </div>
            <div style={{ fontSize: '0.68rem', color: '#94A3B8', fontFamily: 'monospace', wordBreak: 'break-all', marginTop: '2px' }}>
              Unavailable until live report verification endpoint returns a signed digest.
            </div>
          </div>

          <div style={{ fontSize: '0.72rem', color: '#FDE68A', textAlign: 'center' }}>
            Confirm report authenticity directly with the issuing laboratory before making clinical decisions.
          </div>

          {onClose && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  backgroundColor: '#0284C7',
                  color: '#FFF',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 24px',
                  fontWeight: 800,
                  fontSize: '0.85rem',
                  cursor: 'pointer'
                }}
              >
                Close Verification Screen
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
