import React from 'react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const NaturalLanguageBiQueryModal: React.FC<Props> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(7, 12, 22, 0.9)',
        backdropFilter: 'blur(8px)',
        zIndex: 10005,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        style={{
          backgroundColor: '#0F172A',
          color: '#F8FAFC',
          border: '1.5px solid rgba(245, 158, 11, 0.6)',
          borderRadius: '18px',
          width: '100%',
          maxWidth: '640px',
          padding: '26px',
          boxShadow: '0 25px 80px rgba(0, 0, 0, 0.6)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid #334155', paddingBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#FDE68A' }}>
            Natural Language BI Query Co-Pilot (Not Configured)
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#1E293B', border: '1px solid #475569', color: '#E2E8F0', borderRadius: '8px', padding: '4px 10px', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: '#CBD5E1', lineHeight: 1.6 }}>
          Simulated MongoDB pipelines and fabricated revenue numbers (previously shown here) have been removed. DocSearch runs on <strong>PostgreSQL 18</strong> with Row-Level Security.
        </p>
        <div style={{ padding: '12px 14px', borderRadius: '10px', backgroundColor: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.45)', fontSize: '0.8rem', color: '#FDE68A', lineHeight: 1.5 }}>
          To enable real NL-to-SQL BI queries safely, configure a read-only PostgreSQL analytics role, explicit table allowlist, and live <code>GEMINI_API_KEY</code> on the API Gateway.
        </div>
      </div>
    </div>
  );
};
