import React, { useState, useEffect } from 'react';
import { patientApi } from '../../services/patient-api.js';

export interface FamilyCircleMember {
  id: string;
  uhid?: string | undefined;
  name: string;
  relationship: 'SELF' | 'FATHER' | 'MOTHER' | 'SPOUSE' | 'SON' | 'DAUGHTER' | 'OTHER';
  relationshipLabel: string;
  age: number;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  bloodGroup?: string | undefined;
  allergies?: string[] | undefined;
  abhaId: string;
  abhaAddress: string;
  chronicTags: string[];
  activeRxCount: number;
  labReportCount: number;
  avatarIcon: string;
  isPrimaryAccountHolder: boolean;
}

export interface FamilyHealthCircleManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeMemberId?: string | undefined;
  onSelectActiveMember?: ((member: FamilyCircleMember) => void) | undefined;
}

export const FamilyHealthCircleManagerModal: React.FC<FamilyHealthCircleManagerModalProps> = ({
  isOpen,
  onClose,
  activeMemberId = '',
  onSelectActiveMember
}) => {
  const [members, setMembers] = useState<FamilyCircleMember[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const [currentSelectedId, setCurrentSelectedId] = useState<string>(activeMemberId);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);

  // Sync strictly with live server family members (zero fabricated defaults or sessionStorage PHI cache)
  useEffect(() => {
    if (!isOpen) return;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('docsearch_family_circle');
        localStorage.removeItem('docsearch_family_circle');
      } catch {}
    }
    setIsLoading(true);
    setLoadError(null);
    patientApi.getFamilyMembers().then((serverMembers: any) => {
      if (Array.isArray(serverMembers)) {
        const mapped: FamilyCircleMember[] = serverMembers.map((sm: any, idx: number) => ({
          id: sm.id,
          uhid: sm.uhid || `MRN-${String(sm.id).slice(0, 6).toUpperCase()}`,
          name: sm.fullName,
          relationship: (sm.relationship || (idx === 0 ? 'SELF' : 'OTHER')) as any,
          relationshipLabel: sm.relationship || (idx === 0 ? 'Self (Account Holder)' : 'Family Member'),
          age: typeof sm.age === 'number' ? sm.age : 0,
          gender: sm.gender || 'OTHER',
          bloodGroup: sm.bloodGroup || 'Not Set',
          allergies: Array.isArray(sm.allergies) ? sm.allergies : [],
          abhaId: sm.abhaId || '',
          abhaAddress: sm.abhaAddress || '',
          chronicTags: Array.isArray(sm.allergies) && sm.allergies.length > 0 ? sm.allergies : [],
          activeRxCount: sm.activeRxCount ?? 0,
          labReportCount: sm.labReportCount ?? 0,
          avatarIcon: sm.gender === 'FEMALE' ? '👩' : '👤',
          isPrimaryAccountHolder: idx === 0
        }));
        setMembers(mapped);
      } else {
        setMembers([]);
      }
    }).catch((err: unknown) => {
      setMembers([]);
      setLoadError(err instanceof Error ? err.message : 'Unable to load family members from server.');
    }).finally(() => {
      setIsLoading(false);
    });
  }, [isOpen]);

  // New member form fields
  const [newName, setNewName] = useState<string>('');
  const [newRelation, setNewRelation] = useState<FamilyCircleMember['relationship']>('SPOUSE');
  const [newAge, setNewAge] = useState<string>('');
  const [newGender, setNewGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('FEMALE');
  const [newAbha, setNewAbha] = useState<string>('');

  const handleSwitchProfile = (member: FamilyCircleMember) => {
    setCurrentSelectedId(member.id);
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('docsearch:family_member_switched', { detail: member })
        );
      } catch {}
    }
    // Update active patient in API service with that member's actual demographic & clinical fields
    patientApi.setPatient({
      id: member.id,
      uhid: member.uhid || `MRN-${member.id.slice(0, 6).toUpperCase()}`,
      fullName: member.name,
      age: member.age,
      gender: member.gender,
      phone: patientApi.getCurrentPatient()?.phone || '',
      bloodGroup: member.bloodGroup || 'Not Set',
      allergies: Array.isArray(member.allergies) ? member.allergies : [],
      abhaId: member.abhaId || undefined,
      abhaAddress: member.abhaAddress || undefined,
      relationship: member.relationshipLabel,
      activeToken: null
    });
    if (onSelectActiveMember) {
      onSelectActiveMember(member);
    }
    onClose();
  };

  const handleAddNewMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    const relationMap: Record<FamilyCircleMember['relationship'], { label: string; icon: string }> = {
      SELF: { label: 'Self', icon: '👤' },
      FATHER: { label: 'Pita Ji (Father)', icon: '👴' },
      MOTHER: { label: 'Mata Ji (Mother)', icon: '👵' },
      SPOUSE: { label: 'Spouse (Partner)', icon: '👩' },
      SON: { label: 'Beta (Son)', icon: '👦' },
      DAUGHTER: { label: 'Beti (Daughter)', icon: '👧' },
      OTHER: { label: 'Family Relative', icon: '🧑' }
    };

    const currentPhone = patientApi.getCurrentPatient()?.phone;
    if (!currentPhone) {
      setLoadError('Sign in with your verified mobile number before adding family members.');
      return;
    }

    try {
      setLoadError(null);
      const serverPat = await patientApi.addFamilyMember({
        mobileNumber: currentPhone,
        fullName: newName.trim(),
        age: parseInt(newAge, 10) || 0,
        gender: newGender,
        relationship: newRelation
      });
      if (!serverPat?.id) {
        setLoadError('Server did not persist the family member. Please retry.');
        return;
      }

      const newMember: FamilyCircleMember = {
        id: serverPat.id,
        name: newName.trim(),
        relationship: newRelation,
        relationshipLabel: relationMap[newRelation].label,
        age: parseInt(newAge, 10) || 0,
        gender: newGender,
        abhaId: newAbha.trim(),
        abhaAddress: '',
        chronicTags: [],
        activeRxCount: 0,
        labReportCount: 0,
        avatarIcon: relationMap[newRelation].icon,
        isPrimaryAccountHolder: false
      };

      setMembers((prev) => [...prev, newMember]);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to save family member.');
      return;
    }
    setShowAddForm(false);
    setNewName('');
    setNewAge('');
    setNewAbha('');
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(2, 6, 23, 0.88)',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        style={{
          width: '100%',
          maxWidth: '750px',
          maxHeight: '88vh',
          backgroundColor: '#0F172A',
          border: '1.5px solid #0284C7',
          borderRadius: '16px',
          boxShadow: '0 25px 50px -12px rgba(2, 132, 199, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* MODAL HEADER */}
        <div
          style={{
            backgroundColor: '#090D16',
            borderBottom: '1px solid #1E293B',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.4rem' }}>👨‍👩‍👧‍👦</span>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#F8FAFC' }}>
                Family Health Circle & Proxy Vault
              </h3>
              <div style={{ fontSize: '0.75rem', color: '#94A3B8' }}>
                Switch active family profile • Dedicated ABHA Cards • Separate Rx & Lab Vaults
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94A3B8',
              fontSize: '1.25rem',
              cursor: 'pointer',
              padding: '4px'
            }}
          >
            ✕
          </button>
        </div>

        {/* BODY: FAMILY MEMBERS CARDS LIST */}
        <div
          style={{
            padding: '18px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          {loadError && (
            <div role="alert" style={{ padding: '10px 14px', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.45)', color: '#FCA5A5', fontSize: '0.8rem' }}>
              {loadError}
            </div>
          )}
          {isLoading && (
            <div style={{ color: '#94A3B8', fontSize: '0.82rem', padding: '8px 0' }}>
              Loading verified family circle from server...
            </div>
          )}
          {!isLoading && !loadError && members.length === 0 && (
            <div style={{ padding: '20px', borderRadius: '10px', border: '1px dashed #334155', color: '#94A3B8', fontSize: '0.82rem', textAlign: 'center' }}>
              No linked family members found on your account yet. Add a dependent below to create a persisted profile.
            </div>
          )}
          {members.map((m) => {
            const isActive = m.id === currentSelectedId;

            return (
              <div
                key={m.id}
                style={{
                  backgroundColor: isActive ? 'rgba(2, 132, 199, 0.15)' : '#1E293B',
                  border: isActive ? '2px solid #0284C7' : '1px solid #334155',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  transition: 'all 0.15s ease'
                }}
              >
                {/* Member Identity & ABHA */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '46px',
                      height: '46px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      border: '1.5px solid rgba(255, 255, 255, 0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '1.5rem',
                      flexShrink: 0
                    }}
                  >
                    {m.avatarIcon}
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#F8FAFC' }}>
                        {m.name}
                      </span>
                      <span
                        style={{
                          fontSize: '0.68rem',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: m.isPrimaryAccountHolder ? '#0284C7' : 'rgba(255, 255, 255, 0.08)',
                          color: '#FFFFFF',
                          fontWeight: 700
                        }}
                      >
                        {m.relationshipLabel}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.75rem', color: '#94A3B8', marginTop: '2px' }}>
                      {m.age} Yrs • {m.gender} | <span style={{ color: '#38BDF8', fontFamily: 'monospace' }}>ABHA: {m.abhaId}</span>
                    </div>

                    {/* Chronic tags */}
                    <div style={{ display: 'flex', gap: '4px', marginTop: '6px', flexWrap: 'wrap' }}>
                      {m.chronicTags.map((tag, idx) => (
                        <span
                          key={idx}
                          style={{
                            fontSize: '0.65rem',
                            backgroundColor: 'rgba(56, 189, 248, 0.1)',
                            border: '1px solid rgba(56, 189, 248, 0.25)',
                            color: '#38BDF8',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            fontWeight: 600
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right: Switch Profile Button */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                  {isActive ? (
                    <span
                      style={{
                        backgroundColor: '#10B981',
                        color: '#FFFFFF',
                        padding: '4px 12px',
                        borderRadius: '20px',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      ✓ Active Profile
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSwitchProfile(m)}
                      style={{
                        backgroundColor: '#0284C7',
                        border: 'none',
                        color: '#FFFFFF',
                        padding: '6px 14px',
                        borderRadius: '8px',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      Switch To This Profile →
                    </button>
                  )}

                  <div style={{ fontSize: '0.68rem', color: '#64748B' }}>
                    {m.activeRxCount} Prescriptions • {m.labReportCount} Lab Reports
                  </div>
                </div>
              </div>
            );
          })}

          {/* ADD NEW MEMBER COLLAPSIBLE FORM */}
          {showAddForm ? (
            <form
              onSubmit={handleAddNewMember}
              style={{
                backgroundColor: '#090D16',
                border: '1.5px dashed #0284C7',
                borderRadius: '12px',
                padding: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px'
              }}
            >
              <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#38BDF8' }}>
                Add Household Family Member
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '3px' }}>
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Meera Sharma"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#1E293B',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      color: '#FFF',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '3px' }}>
                    Relationship
                  </label>
                  <select
                    value={newRelation}
                    onChange={(e) => setNewRelation(e.target.value as any)}
                    style={{
                      width: '100%',
                      backgroundColor: '#1E293B',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      color: '#FFF',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  >
                    <option value="FATHER">Pita Ji (Father)</option>
                    <option value="MOTHER">Mata Ji (Mother)</option>
                    <option value="SPOUSE">Pati / Patni (Spouse)</option>
                    <option value="SON">Beta (Son)</option>
                    <option value="DAUGHTER">Beti (Daughter)</option>
                    <option value="OTHER">Other Relative</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '3px' }}>
                    Age (Years)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    required
                    placeholder="e.g. 45"
                    value={newAge}
                    onChange={(e) => setNewAge(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#1E293B',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      color: '#FFF',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '3px' }}>
                    Gender
                  </label>
                  <select
                    value={newGender}
                    onChange={(e) => setNewGender(e.target.value as any)}
                    style={{
                      width: '100%',
                      backgroundColor: '#1E293B',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      color: '#FFF',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  >
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.72rem', color: '#94A3B8', marginBottom: '3px' }}>
                    ABHA ID (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="91-XXXX-XXXX-XXXX"
                    value={newAbha}
                    onChange={(e) => setNewAbha(e.target.value)}
                    style={{
                      width: '100%',
                      backgroundColor: '#1E293B',
                      border: '1px solid #334155',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      color: '#FFF',
                      fontSize: '0.8rem',
                      outline: 'none'
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  style={{
                    backgroundColor: 'transparent',
                    border: '1px solid #334155',
                    color: '#94A3B8',
                    padding: '6px 14px',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    cursor: 'pointer'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    backgroundColor: '#10B981',
                    border: 'none',
                    color: '#FFFFFF',
                    padding: '6px 16px',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  + Add To Circle
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                border: '1.5px dashed #334155',
                borderRadius: '12px',
                padding: '12px',
                color: '#38BDF8',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                transition: 'all 0.15s ease'
              }}
            >
              <span>+ Add Another Family Member / Dependent</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
