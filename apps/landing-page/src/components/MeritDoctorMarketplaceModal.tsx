import React, { useState, useEffect, useMemo } from 'react';
import { DocSearchLogo, Button, Badge } from '@docsearch/ui-kit';
import { secureFetch } from '../utils/secure-fetch.js';

export interface DoctorListing {
  id: string;
  name: string;
  degree: string;
  specialty: string;
  experienceYears: number | null;
  hospitalName: string;
  portalSlug?: string | null;
  consultationFee: number | null;
  isOnlineForVideo: boolean;
}

export interface MeritDoctorMarketplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBookInClinic?: (doctor: DoctorListing) => void;
  onBookVideo?: (doctor: DoctorListing) => void;
}

export const MeritDoctorMarketplaceModal: React.FC<MeritDoctorMarketplaceModalProps> = ({
  isOpen,
  onClose,
  onBookInClinic,
  onBookVideo
}) => {
  const [doctors, setDoctors] = useState<DoctorListing[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'IN_CLINIC' | 'VIDEO'>('ALL');
  const [maxFee, setMaxFee] = useState<number>(2500);
  const [bookingNotice, setBookingNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadDoctors = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await secureFetch('/api/v1/public/marketplace/doctors');
        const json = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok || !json?.success || !Array.isArray(json.data)) {
          setError(json?.message || 'Unable to load doctor directory from the server.');
          setDoctors([]);
          return;
        }
        setDoctors(json.data as DoctorListing[]);
      } catch {
        if (!active) return;
        setError('Network error while loading the public doctor directory.');
        setDoctors([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadDoctors();
    return () => {
      active = false;
    };
  }, [isOpen]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      const q = searchQuery.trim().toLowerCase();
      const matchQuery =
        !q ||
        doc.name.toLowerCase().includes(q) ||
        doc.specialty.toLowerCase().includes(q) ||
        doc.hospitalName.toLowerCase().includes(q);
      const matchFee = doc.consultationFee === null || doc.consultationFee <= maxFee;
      const matchMode = filterMode === 'ALL' || (filterMode === 'VIDEO' && doc.isOnlineForVideo) || filterMode === 'IN_CLINIC';
      return matchQuery && matchFee && matchMode;
    });
  }, [doctors, searchQuery, maxFee, filterMode]);

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(5, 10, 24, 0.88)',
        backdropFilter: 'blur(10px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1040px',
          maxHeight: '92vh',
          backgroundColor: '#0F172A',
          borderRadius: '24px',
          border: '1px solid rgba(56, 189, 248, 0.3)',
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.9), 0 0 40px rgba(56, 189, 248, 0.1)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.9))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <DocSearchLogo size="sm" variant="compact" />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: '#F8FAFC' }}>
                  Doctor & Clinic Directory
                </h2>
                <Badge variant="success">Live DB Directory</Badge>
              </div>
              <p style={{ margin: '3px 0 0 0', fontSize: '0.8rem', color: '#94A3B8' }}>
                Published practitioners sourced directly from PostgreSQL — zero paid ads or placeholder profiles.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#F8FAFC',
              borderRadius: '10px',
              width: '36px',
              height: '36px',
              cursor: 'pointer',
              fontSize: '1.1rem'
            }}
            aria-label="Close directory"
          >
            ✕
          </button>
        </div>

        {/* Search & Filters */}
        <div style={{ padding: '14px 24px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search doctor, specialty, or hospital..."
            style={{
              flex: 1,
              minWidth: '220px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              backgroundColor: '#1E293B',
              color: '#F8FAFC',
              fontSize: '0.85rem'
            }}
          />
          <div style={{ display: 'flex', gap: '6px' }}>
            {(['ALL', 'IN_CLINIC', 'VIDEO'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFilterMode(m)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: filterMode === m ? '#38BDF8' : 'rgba(255, 255, 255, 0.1)',
                  backgroundColor: filterMode === m ? 'rgba(56, 189, 248, 0.15)' : 'rgba(255, 255, 255, 0.04)',
                  color: filterMode === m ? '#38BDF8' : '#94A3B8',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {m === 'ALL' ? 'All Modes' : m === 'IN_CLINIC' ? 'In-Clinic' : 'Video Consult'}
              </button>
            ))}
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: '#CBD5E1' }}>
            <span>Max Fee: ₹{maxFee}</span>
            <input type="range" min={100} max={5000} step={100} value={maxFee} onChange={(e) => setMaxFee(Number(e.target.value))} />
          </label>
        </div>

        {/* Notice Banner */}
        {bookingNotice && (
          <div
            style={{
              padding: '10px 24px',
              backgroundColor: 'rgba(14, 165, 233, 0.18)',
              borderBottom: '1px solid #0EA5E9',
              color: '#BAE6FD',
              fontSize: '0.85rem',
              fontWeight: 600,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}
          >
            <span>{bookingNotice}</span>
            <button type="button" onClick={() => setBookingNotice(null)} style={{ background: 'none', border: 'none', color: '#BAE6FD', cursor: 'pointer' }}>
              ✕
            </button>
          </div>
        )}

        {/* Doctors List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94A3B8' }}>
              Loading published doctors from database...
            </div>
          ) : error ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: '#FCA5A5' }}>
              <p style={{ fontSize: '0.95rem', fontWeight: 700, margin: 0 }}>{error}</p>
            </div>
          ) : filteredDoctors.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94A3B8' }}>
              <p style={{ marginTop: 0, fontSize: '1rem', fontWeight: 600, color: '#E2E8F0' }}>
                No published doctors match your search yet.
              </p>
              <p style={{ fontSize: '0.82rem', maxWidth: '480px', margin: '8px auto 16px' }}>
                Verified hospitals and clinics appear here automatically once onboarded and published by HQ KYC review.
              </p>
              {(searchQuery || filterMode !== 'ALL') && (
                <Button variant="secondary" size="sm" onClick={() => { setSearchQuery(''); setFilterMode('ALL'); setMaxFee(2500); }}>
                  Reset Filters
                </Button>
              )}
            </div>
          ) : (
            filteredDoctors.map((doc) => (
              <div
                key={doc.id}
                style={{
                  backgroundColor: 'rgba(30, 41, 59, 0.65)',
                  borderRadius: '16px',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  padding: '16px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '16px'
                }}
              >
                <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flex: 1, minWidth: '280px' }}>
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      borderRadius: '14px',
                      backgroundColor: 'rgba(56, 189, 248, 0.15)',
                      border: '1px solid rgba(56, 189, 248, 0.3)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.5rem'
                    }}
                  >
                    👨‍⚕️
                  </div>
                  <div>
                    <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#F8FAFC' }}>{doc.name}</div>
                    <div style={{ fontSize: '0.78rem', color: '#94A3B8', marginTop: '2px' }}>
                      {doc.degree}
                      {doc.experienceYears !== null ? ` • ${doc.experienceYears} Yrs Exp` : ''}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: '#38BDF8', fontWeight: 700, marginTop: '2px' }}>{doc.specialty}</div>
                    <div style={{ fontSize: '0.75rem', color: '#CBD5E1', marginTop: '3px' }}>🏥 {doc.hospitalName}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '10px', minWidth: '200px' }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#34D399' }}>
                    {doc.consultationFee !== null ? `₹${doc.consultationFee}` : 'Fee at clinic'}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        if (onBookInClinic) {
                          onBookInClinic(doc);
                        } else {
                          setBookingNotice(`Open ${doc.hospitalName}'s booking portal to reserve a real OPD token with ${doc.name}.`);
                        }
                      }}
                    >
                      Book In-Clinic
                    </Button>
                    {doc.isOnlineForVideo && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (onBookVideo) {
                            onBookVideo(doc);
                          } else {
                            setBookingNotice(`Video consultation requires signing in via the hospital booking portal for ${doc.name}.`);
                          }
                        }}
                      >
                        Video Consult
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 24px',
            backgroundColor: 'rgba(15, 23, 42, 0.95)',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.75rem',
            color: '#64748B'
          }}
        >
          <span>DocSearch Public Directory • 0% Commission • Zero Paid Ad Ranking</span>
          <span style={{ color: '#38BDF8', fontWeight: 700 }}>PostgreSQL Live Feed</span>
        </div>
      </div>
    </div>
  );
};
