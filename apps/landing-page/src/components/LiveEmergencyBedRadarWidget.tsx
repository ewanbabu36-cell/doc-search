import React from 'react';

export const LiveEmergencyBedRadarWidget: React.FC = () => {
  return (
    <div
      style={{
        backgroundColor: '#0B0F19',
        border: '1.5px solid #DC2626',
        borderRadius: '18px',
        padding: '24px',
        color: '#F8FAFC'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '12px' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#F8FAFC' }}>
            Emergency Bed Availability Feed
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#94A3B8' }}>
            Live public ICU/ventilator telemetry is not yet connected from participating hospitals. Static sample bed counts and mock SOS dispatches have been disabled for patient safety.
          </p>
        </div>
        <span
          style={{
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '0.72rem',
            fontWeight: 700,
            backgroundColor: 'rgba(245, 158, 11, 0.15)',
            border: '1px solid rgba(245, 158, 11, 0.5)',
            color: '#FDE68A'
          }}
        >
          Live Feed Pending
        </span>
      </div>

      <div
        style={{
          padding: '14px 16px',
          borderRadius: '12px',
          backgroundColor: 'rgba(220, 38, 38, 0.14)',
          border: '1px solid rgba(220, 38, 38, 0.5)',
          fontSize: '0.85rem',
          color: '#FECACA',
          lineHeight: 1.5
        }}
      >
        <strong>In a real medical emergency, do not wait on this portal.</strong> Call India&apos;s national emergency helpline{' '}
        <a href="tel:112" style={{ color: '#FFFFFF', fontWeight: 800, textDecoration: 'underline' }}>112</a> or ambulance helpline{' '}
        <a href="tel:108" style={{ color: '#FFFFFF', fontWeight: 800, textDecoration: 'underline' }}>108</a> immediately, or proceed to the nearest hospital emergency department.
      </div>
    </div>
  );
};
