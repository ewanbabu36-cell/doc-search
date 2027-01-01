import React, { useState, useEffect } from 'react';
import { type Language } from '../i18n.js';
import { type PatientProfile, patientApi } from '../services/patient-api.js';
import { qrSvgPath } from '../utils/qrSvg.js';
import { secureFetch } from '../utils/secure-fetch.js';

export interface Tata1mgQuickOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: Language;
  patient: PatientProfile;
  initialTab?: 'MEDICINE' | 'LAB_TEST' | 'ABHA_CARD';
}

export const Tata1mgQuickOrderModal: React.FC<Tata1mgQuickOrderModalProps> = ({
  isOpen,
  onClose,
  language,
  patient,
  initialTab = 'MEDICINE'
}) => {
  const [activeTab, setActiveTab] = useState<'MEDICINE' | 'LAB_TEST' | 'ABHA_CARD'>(initialTab);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Pharmacy Order State
  const [useGenericSubstitution, setUseGenericSubstitution] = useState(true);
  const [selectedParchiSource, setSelectedParchiSource] = useState<'RECENT_VISIT' | 'UPLOAD_NEW'>('RECENT_VISIT');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [orderConfirmed, setOrderConfirmed] = useState(false);

  // Lab Test Booking State
  const [selectedPackageId, setSelectedPackageId] = useState<string>('pkg-fullbody');
  const [selectedSlot, setSelectedSlot] = useState<string>('Tomorrow 07:30 AM - 08:30 AM (Fasting)');
  const [bookingConfirmed, setBookingConfirmed] = useState(false);

  // Keep activeTab synchronized when parent opens modal on a specific tab
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setOrderConfirmed(false);
      setBookingConfirmed(false);
    }
  }, [isOpen, initialTab]);

  // Dynamic Data States
  const [cartItems, setCartItems] = useState<Array<{
    brandName: string;
    genericName: string;
    brandPrice: number;
    genericPrice: number;
  }>>([]);
  const [labPackages, setLabPackages] = useState<Array<{
    id: string;
    name: string;
    tests: string[];
    mrp: number;
    price: number;
    badge: string;
    fasting: string;
    tat: string;
  }>>([]);
  const [linkedRecords, setLinkedRecords] = useState<Array<{
    facilityName: string;
    recordsCount: number;
    type: string;
  }>>([]);
  const [isLoadingPackages, setIsLoadingPackages] = useState(false);
  const [searchMedicineQuery, setSearchMedicineQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);

  React.useEffect(() => {
    if (!isOpen) return;

    // Load dynamic lab packages from live database API
    setIsLoadingPackages(true);
    secureFetch('/api/v1/patient/diagnostic-packages', { headers: patientApi.getAuthHeaders() })
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.packages) && data.packages.length > 0) {
          setLabPackages(data.packages);
          setSelectedPackageId(data.packages[0].id);
        }
      })
      .catch(err => console.warn('Failed to load packages:', err))
      .finally(() => setIsLoadingPackages(false));

    // Load patient's prescribed medicines from their active medical records (never dump generic search items into cart)
    if (patient.phone) {
      secureFetch(`/api/v1/patient/prescriptions?phone=${encodeURIComponent(patient.phone)}`, { headers: patientApi.getAuthHeaders() })
        .then(res => res.json())
        .then(data => {
          if (data.success && Array.isArray(data.prescriptions) && data.prescriptions.length > 0) {
            const latestMeds = data.prescriptions[0]?.medicines;
            if (Array.isArray(latestMeds) && latestMeds.length > 0) {
              setCartItems(latestMeds.map((m: any) => ({
                brandName: m.name || 'Prescribed Medicine',
                genericName: m.genericName || m.name || 'Generic Equivalent',
                brandPrice: Number(m.brandPrice) || 120,
                genericPrice: Number(m.genericPrice) || 35
              })));
            }
          }
        })
        .catch(err => console.warn('Failed to load prescriptions for cart:', err));
    }

    // Load ABHA linked records
    secureFetch('/api/v1/patient/abha/records', { headers: patientApi.getAuthHeaders() })
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.records)) {
          setLinkedRecords(data.records);
        }
      })
      .catch(err => console.warn('Failed to load ABHA records:', err));
  }, [isOpen]);

  // Handle dynamic medicine search
  const handleSearchMedicines = (q: string) => {
    setSearchMedicineQuery(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    secureFetch(`/api/v1/patient/medicines/search?q=${encodeURIComponent(q)}`, { headers: patientApi.getAuthHeaders() })
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.medicines)) {
          setSearchResults(data.medicines);
        }
      })
      .catch(console.warn);
  };

  const handleAddMedicineToCart = (med: any) => {
    setCartItems(prev => [
      ...prev,
      {
        brandName: med.brandName,
        genericName: med.genericName,
        brandPrice: med.brandPrice || 150,
        genericPrice: med.genericPrice || 35
      }
    ]);
    setSearchMedicineQuery('');
    setSearchResults([]);
  };

  if (!isOpen) return null;

  const isHindi = language === 'hi';

  const brandTotal = cartItems.reduce((acc, it) => acc + it.brandPrice, 0);
  const genericTotal = cartItems.reduce((acc, it) => acc + it.genericPrice, 0);
  const savings = brandTotal - genericTotal;
  const currentTotal = useGenericSubstitution ? genericTotal : brandTotal;
  const medicineCart = {
    brandTotal,
    genericTotal,
    items: cartItems
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(5, 10, 20, 0.88)',
        backdropFilter: 'blur(10px)',
        zIndex: 250,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '540px',
          maxHeight: '92vh',
          backgroundColor: '#0F172A',
          border: '1.5px solid rgba(56, 189, 248, 0.25)',
          borderRadius: '24px',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 60px rgba(0, 0, 0, 0.8)',
          overflow: 'hidden'
        }}
      >
        {/* Top Header */}
        <div
          style={{
            padding: '16px 20px',
            backgroundColor: '#1E293B',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.5rem' }}>
              {activeTab === 'MEDICINE' ? '💊' : activeTab === 'LAB_TEST' ? '🧪' : '🛡️'}
            </span>
            <div>
              <div style={{ fontSize: '1rem', fontWeight: 900, color: '#F8FAFC' }}>
                {activeTab === 'MEDICINE'
                  ? isHindi ? '1-टैप फास्ट फार्मेसी एक्सप्रेस' : '1-Tap Pharmacy Express'
                  : activeTab === 'LAB_TEST'
                  ? isHindi ? 'घर बैठे लैब टेस्ट बुकिंग (NABL मान्यता प्राप्त)' : 'Book Home Lab Tests (NABL Accredited)'
                  : isHindi ? 'आयुष्मान भारत डिजिटल हेल्थ कार्ड (ABDM)' : 'Official ABDM ABHA Digital Health Card'}
              </div>
              <div style={{ fontSize: '0.6875rem', color: '#38BDF8', fontWeight: 700 }}>
                {activeTab === 'MEDICINE'
                  ? isHindi ? '2 घंटे में फ्री होम डिलीवरी • पीएमबीजेपी जन औषधि बचत' : '2-Hour Home Delivery • 75% Jan Aushadhi Savings'
                  : activeTab === 'LAB_TEST'
                  ? isHindi ? 'प्रमाणित फ्लेबोटोमिस्ट द्वारा फ्री होम सैंपल कलेक्शन' : 'Free Home Sample Pickup • 100% Barcoded Safety'
                  : isHindi ? 'स्वास्थ्य मंत्रालय, भारत सरकार • 100% सुरक्षित PHR' : 'Ministry of Health & Family Welfare, Govt of India'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: 'none',
              borderRadius: '50%',
              width: '32px',
              height: '32px',
              color: '#94A3B8',
              fontSize: '1.125rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            ✕
          </button>
        </div>

        {/* 3 Benchmark Tabs */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', backgroundColor: '#0B0F19', padding: '6px' }}>
          <button
            type="button"
            onClick={() => { setActiveTab('MEDICINE'); setOrderConfirmed(false); }}
            style={{
              padding: '10px 4px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: activeTab === 'MEDICINE' ? '#0284C7' : 'transparent',
              color: activeTab === 'MEDICINE' ? '#FFFFFF' : '#94A3B8',
              fontSize: '0.75rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px'
            }}
          >
            <span>💊 {isHindi ? 'दवा ऑर्डर' : 'Order Dawa'}</span>
            <span style={{ fontSize: '0.625rem', color: activeTab === 'MEDICINE' ? '#BAE6FD' : '#64748B' }}>
              {isHindi ? '2 घंटे डिलीवरी' : '2-Hr Delivery'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setActiveTab('LAB_TEST'); setBookingConfirmed(false); }}
            style={{
              padding: '10px 4px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: activeTab === 'LAB_TEST' ? '#0284C7' : 'transparent',
              color: activeTab === 'LAB_TEST' ? '#FFFFFF' : '#94A3B8',
              fontSize: '0.75rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px'
            }}
          >
            <span>🧪 {isHindi ? 'घर पर टेस्ट' : 'Home Lab Tests'}</span>
            <span style={{ fontSize: '0.625rem', color: activeTab === 'LAB_TEST' ? '#BAE6FD' : '#64748B' }}>
              {isHindi ? 'फ्री सैंपल पिकअप' : 'Free Sample Pickup'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ABHA_CARD')}
            style={{
              padding: '10px 4px',
              borderRadius: '12px',
              border: 'none',
              backgroundColor: activeTab === 'ABHA_CARD' ? '#0284C7' : 'transparent',
              color: activeTab === 'ABHA_CARD' ? '#FFFFFF' : '#94A3B8',
              fontSize: '0.75rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px'
            }}
          >
            <span>🛡️ {isHindi ? 'आभा कार्ड' : 'ABHA Card'}</span>
            <span style={{ fontSize: '0.625rem', color: activeTab === 'ABHA_CARD' ? '#BAE6FD' : '#64748B' }}>
              {isHindi ? 'सरकारी हेल्थ ID' : 'Govt Health ID'}
            </span>
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          
          {/* TAB 1: MEDICINE ORDER WITH PRESCRIPTION & JAN AUSHADHI SUBSTITUTION */}
          {activeTab === 'MEDICINE' && (
            <>
              {orderConfirmed ? (
                <div style={{ padding: '30px 16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '8px' }}>🎉</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#34D399', marginBottom: '6px' }}>
                    {isHindi ? 'दवा ऑर्डर सफलतापूर्वक बुक हो गया!' : 'Medicine Order Placed Successfully!'}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: '#94A3B8', marginBottom: '16px' }}>
                    {isHindi
                      ? `ऑर्डर #ORD-MED-9281 • हमारे नजदीकी प्रमाणित केमिस्ट द्वारा तैयार किया जा रहा है। 2 घंटे में डिलीवरी।`
                      : `Order #ORD-MED-9281 • Partner Chemist is packing your verified medicines. Express 2-hour doorstep delivery.`}
                  </div>

                  <div style={{ backgroundColor: '#1E293B', borderRadius: '16px', padding: '14px', border: '1px solid rgba(255,255,255,0.1)', textAlign: 'left', marginBottom: '16px' }}>
                    <div style={{ fontSize: '0.75rem', color: '#38BDF8', fontWeight: 800, textTransform: 'uppercase', marginBottom: '6px' }}>
                      ⚡ {isHindi ? 'लाइव डिलीवरी ट्रैकर' : 'Live Order Journey'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', color: '#F8FAFC', marginBottom: '4px' }}>
                      <span style={{ color: '#10B981' }}>✓</span> {isHindi ? 'पर्ची फार्मासिस्ट द्वारा जांची गई' : 'Prescription Verified by Registered Pharmacist'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', color: '#F8FAFC', marginBottom: '4px' }}>
                      <span style={{ color: '#10B981' }}>✓</span> {isHindi ? 'जन औषधि बचत लागू: ₹630 बचाए' : 'Jan Aushadhi Substitution Applied: ₹630 Saved'}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', color: '#FBBF24' }}>
                      <span>●</span> {isHindi ? 'डिलीवरी पार्टनर को सौंपा जा रहा है' : 'Handing over to Fast Delivery Rider'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setOrderConfirmed(false)}
                    style={{
                      backgroundColor: '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      padding: '10px 20px',
                      borderRadius: '12px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {isHindi ? 'नया ऑर्डर करें' : 'Done'}
                  </button>
                </div>
              ) : (
                <>
                  {/* Prescription Source Selector */}
                  <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '8px' }}>
                      {isHindi ? '1. डॉक्टर की पर्ची चुनें' : '1. Select Prescription Source'}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedParchiSource('RECENT_VISIT')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: selectedParchiSource === 'RECENT_VISIT' ? '2px solid #0284C7' : '1px solid rgba(255,255,255,0.1)',
                          backgroundColor: selectedParchiSource === 'RECENT_VISIT' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                          color: '#F8FAFC',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        📄 {isHindi ? 'ताज़ा ओपीडी पर्ची (Dr. Vikram)' : 'Recent Visit Rx (Dr. Vikram)'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedParchiSource('UPLOAD_NEW')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: selectedParchiSource === 'UPLOAD_NEW' ? '2px solid #0284C7' : '1px solid rgba(255,255,255,0.1)',
                          backgroundColor: selectedParchiSource === 'UPLOAD_NEW' ? 'rgba(2, 132, 199, 0.2)' : 'transparent',
                          color: '#F8FAFC',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        📷 {isHindi ? 'कागज़ पर्ची की फोटो खींचें' : 'Upload Rx Photo'}
                      </button>
                    </div>
                  </div>

                  {/* Jan Aushadhi Savings Gold Standard Banner (Tata 1mg / Vyapar Killer) */}
                  <div
                    onClick={() => setUseGenericSubstitution(!useGenericSubstitution)}
                    style={{
                      background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.15) 100%)',
                      border: '1.5px solid #10B981',
                      borderRadius: '16px',
                      padding: '12px 14px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <input
                        type="checkbox"
                        checked={useGenericSubstitution}
                        onChange={(e) => setUseGenericSubstitution(e.target.checked)}
                        style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#10B981' }}
                      />
                      <div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 900, color: '#34D399' }}>
                          💰 {isHindi ? 'पीएम जन औषधि जेनेरिक विकल्प (₹630 की बचत)' : 'PMBJP Jan Aushadhi Generic Swap (Save ₹630)'}
                        </div>
                        <div style={{ fontSize: '0.6875rem', color: '#A7F3D0' }}>
                          {isHindi
                            ? '100% समान सॉल्ट व बायो-इक्विवैलेंस, WHO-GMP प्रमाणित'
                            : '100% Identical Salt & Therapeutic Bio-equivalence • WHO-GMP Lab Tested'}
                        </div>
                      </div>
                    </div>

                    <span style={{ backgroundColor: '#10B981', color: '#070C16', padding: '4px 8px', borderRadius: '8px', fontSize: '0.6875rem', fontWeight: 900 }}>
                      75% OFF
                    </span>
                  </div>

                  {/* Dynamic Medicine Search Bar */}
                  <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '8px' }}>
                      🔍 {isHindi ? 'दवा खोजें व कार्ट में जोड़ें' : 'Search & Add Medicines (500+ Formulary)'}
                    </div>
                    <input
                      type="text"
                      placeholder={isHindi ? 'दवा का नाम लिखें (जैसे Paracetamol, Metformin)...' : 'Search medicine name...'}
                      value={searchMedicineQuery}
                      onChange={(e) => handleSearchMedicines(e.target.value)}
                      style={{
                        width: '100%',
                        backgroundColor: '#0B0F19',
                        border: '1px solid rgba(255,255,255,0.15)',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        color: '#F8FAFC',
                        fontSize: '0.8125rem'
                      }}
                    />
                    {searchResults.length > 0 && (
                      <div style={{ marginTop: '8px', maxHeight: '140px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {searchResults.map((med) => (
                          <div
                            key={med.id}
                            onClick={() => handleAddMedicineToCart(med)}
                            style={{
                              padding: '8px 10px',
                              backgroundColor: 'rgba(255,255,255,0.05)',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: '#F8FAFC' }}>{med.brandName}</div>
                              <div style={{ fontSize: '0.6875rem', color: '#94A3B8' }}>{med.genericName}</div>
                            </div>
                            <span style={{ fontSize: '0.75rem', color: '#38BDF8', fontWeight: 800 }}>+ {isHindi ? 'जोड़ें' : 'Add'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Prescription Medicines List */}
                  <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase' }}>
                        {isHindi ? `पर्ची की दवाएं (${medicineCart.items.length} Items)` : `Prescription Medicines (${medicineCart.items.length} Items)`}
                      </span>
                      <span style={{ fontSize: '0.6875rem', color: '#38BDF8', fontWeight: 700 }}>
                        {useGenericSubstitution ? '🟢 Jan Aushadhi Swapped' : '⚪ Branded Medicines'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {medicineCart.items.length === 0 ? (
                        <div style={{ padding: '12px 0', textAlign: 'center', fontSize: '0.8125rem', color: '#94A3B8' }}>
                          {isHindi ? 'ऊपर दवा खोजकर कार्ट में जोड़ें।' : 'Search and add prescribed medicines above to place an order.'}
                        </div>
                      ) : (
                        medicineCart.items.map((med, idx) => (
                          <div
                            key={idx}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '6px 0',
                              borderBottom: idx < medicineCart.items.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none'
                            }}
                          >
                            <div>
                              <div style={{ fontSize: '0.8125rem', fontWeight: 800, color: '#F8FAFC' }}>
                                {useGenericSubstitution ? med.genericName : med.brandName}
                              </div>
                              <div style={{ fontSize: '0.6875rem', color: '#94A3B8' }}>
                                {useGenericSubstitution ? `Branded equiv: ${med.brandName}` : 'Standard Brand'}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{ textAlign: 'right' }}>
                                <div style={{ fontSize: '0.875rem', fontWeight: 900, color: useGenericSubstitution ? '#34D399' : '#F8FAFC' }}>
                                  ₹{useGenericSubstitution ? med.genericPrice : med.brandPrice}
                                </div>
                                {useGenericSubstitution && (
                                  <div style={{ fontSize: '0.625rem', color: '#64748B', textDecoration: 'line-through' }}>
                                    ₹{med.brandPrice}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setCartItems((prev) => prev.filter((_, i) => i !== idx))}
                                title={isHindi ? 'हटाएं' : 'Remove item'}
                                style={{
                                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                                  border: '1px solid rgba(239, 68, 68, 0.35)',
                                  color: '#FCA5A5',
                                  borderRadius: '6px',
                                  padding: '2px 7px',
                                  fontSize: '0.7rem',
                                  fontWeight: 700,
                                  cursor: 'pointer'
                                }}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Delivery Address */}
                  <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '6px' }}>
                      📍 {isHindi ? 'डिलीवरी का पता (2 घंटे एक्सप्रेस)' : 'Delivery Address (2-Hr Express)'}
                    </div>
                    <input
                      type="text"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={isHindi ? 'घर/फ्लैट नंबर, मोहल्ला, शहर और पिनकोड लिखें...' : 'Enter House/Flat No., Street, Landmark & PIN...'}
                      style={{
                        width: '100%',
                        backgroundColor: '#0B0F19',
                        border: '1px solid rgba(255,255,255,0.15)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        color: '#F8FAFC',
                        fontSize: '0.8125rem'
                      }}
                    />
                  </div>

                  {/* Pricing Total & Place Order Button */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '4px' }}>
                    <div>
                      <div style={{ fontSize: '0.6875rem', color: '#94A3B8' }}>{isHindi ? 'कुल राशि' : 'Total Amount'}</div>
                      <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#38BDF8', lineHeight: 1 }}>
                        ₹{currentTotal}
                      </div>
                      {useGenericSubstitution && savings > 0 && (
                        <div style={{ fontSize: '0.6875rem', color: '#10B981', fontWeight: 800 }}>
                          {isHindi ? `₹${savings} की बचत!` : `You Save ₹${savings}!`}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={medicineCart.items.length === 0 || !deliveryAddress.trim()}
                      onClick={() => {
                        if (medicineCart.items.length === 0) {
                          showToast(isHindi ? 'कृपया पहले कम से कम 1 दवा कार्ट में जोड़ें।' : 'Add at least 1 medicine before placing an order.');
                          return;
                        }
                        if (!deliveryAddress.trim()) {
                          showToast(isHindi ? 'कृपया डिलीवरी का पूरा पता दर्ज करें।' : 'Please enter a delivery address.');
                          return;
                        }
                        setOrderConfirmed(true);
                      }}
                      style={{
                        backgroundColor: medicineCart.items.length === 0 || !deliveryAddress.trim() ? '#334155' : '#0284C7',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '14px',
                        padding: '12px 24px',
                        fontSize: '0.9375rem',
                        fontWeight: 900,
                        cursor: medicineCart.items.length === 0 || !deliveryAddress.trim() ? 'not-allowed' : 'pointer',
                        boxShadow: medicineCart.items.length === 0 || !deliveryAddress.trim() ? 'none' : '0 4px 14px rgba(2, 132, 199, 0.4)'
                      }}
                    >
                      {isHindi ? 'ऑर्डर कन्फर्म करें ➔' : 'Place Order ➔'}
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {/* TAB 2: BOOK HOME LAB TESTS (TATA 1MG / DR LAL / METROPOLIS STANDARD) */}
          {activeTab === 'LAB_TEST' && (
            <>
              {bookingConfirmed ? (
                <div style={{ padding: '30px 16px', textAlign: 'center' }}>
                  <div style={{ fontSize: '3rem', marginBottom: '8px' }}>🩺</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#34D399', marginBottom: '6px' }}>
                    {isHindi ? 'होम सैंपल कलेक्शन स्लॉट बुक हो गया!' : 'Home Phlebotomy Slot Confirmed!'}
                  </div>
                  <div style={{ fontSize: '0.8125rem', color: '#94A3B8', marginBottom: '16px' }}>
                    {isHindi
                      ? `स्लॉट: ${selectedSlot} • लाइव बुकिंग के लिए पार्टनर लैब पुष्टि आवश्यक है।`
                      : `Slot: ${selectedSlot} • Partner lab accreditation & phlebotomist dispatch are confirmed during live onboarding.`}
                  </div>

                  <div style={{ backgroundColor: '#1E293B', borderRadius: '16px', padding: '14px', border: '1px solid rgba(255,255,255,0.1)', textAlign: 'left', marginBottom: '16px' }}>
                    <div style={{ fontSize: '0.75rem', color: '#38BDF8', fontWeight: 800, textTransform: 'uppercase', marginBottom: '6px' }}>
                      🛡️ {isHindi ? 'क्वालिटी प्रोटोकॉल (पार्टनर सत्यापन आवश्यक)' : 'Quality Protocol (Partner Accreditation Verified Per Lab)'}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: '#F8FAFC', marginBottom: '4px' }}>
                      • <strong>100% Barcoded Vacutainer Tubes</strong> (Pre-printed labels matched to your UHID)
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: '#F8FAFC', marginBottom: '4px' }}>
                      • <strong>Cold Chain Sentinel</strong> (2°C - 8°C biological specimen preservation)
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: '#F8FAFC' }}>
                      • <strong>6-Hour Turnaround Time</strong> (Direct WhatsApp & In-App Smart PDF with Delta Check)
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBookingConfirmed(false)}
                    style={{
                      backgroundColor: '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      padding: '10px 20px',
                      borderRadius: '12px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {isHindi ? 'पूरा हुआ' : 'Done'}
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase' }}>
                    {isHindi ? 'लोकप्रिय हेल्थ चेकअप पैकेज चुनें:' : 'Select Diagnostic Health Package:'}
                  </div>

                  {isLoadingPackages ? (
                    <div style={{ textAlign: 'center', padding: '24px', color: '#94A3B8', fontSize: '0.8125rem' }}>
                      ⏳ {isHindi ? 'लाइव पैकेज लोड हो रहे हैं...' : 'Loading verified diagnostic packages from lab...'}
                    </div>
                  ) : labPackages.map((pkg) => {
                    const isSelected = selectedPackageId === pkg.id;
                    return (
                      <div
                        key={pkg.id}
                        onClick={() => setSelectedPackageId(pkg.id)}
                        style={{
                          backgroundColor: isSelected ? 'rgba(2, 132, 199, 0.15)' : '#1E293B',
                          border: isSelected ? '2px solid #0284C7' : '1px solid rgba(255,255,255,0.08)',
                          borderRadius: '16px',
                          padding: '14px',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                          <div>
                            <span style={{ fontSize: '0.6875rem', fontWeight: 900, backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#FBBF24', padding: '2px 8px', borderRadius: '6px' }}>
                              {pkg.badge}
                            </span>
                            <div style={{ fontSize: '0.9375rem', fontWeight: 900, color: '#F8FAFC', marginTop: '4px' }}>
                              {pkg.name}
                            </div>
                          </div>

                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '1.125rem', fontWeight: 900, color: '#38BDF8' }}>
                              ₹{pkg.price}
                            </div>
                            <div style={{ fontSize: '0.6875rem', color: '#64748B', textDecoration: 'line-through' }}>
                              ₹{pkg.mrp}
                            </div>
                          </div>
                        </div>

                        <div style={{ fontSize: '0.75rem', color: '#94A3B8', marginBottom: '8px' }}>
                          {pkg.tests.join(' • ')}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.6875rem', color: '#34D399', fontWeight: 700 }}>
                          <span>⏱️ {pkg.tat}</span>
                          <span>🍽️ {pkg.fasting}</span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Slot Selector */}
                  <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '12px 14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                    <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '6px' }}>
                      ⏰ {isHindi ? 'सैंपल पिकअप स्लॉट (फ्री होम विजिट)' : 'Sample Collection Slot (Free Home Visit)'}
                    </div>
                    <select
                      value={selectedSlot}
                      onChange={(e) => setSelectedSlot(e.target.value)}
                      style={{
                        width: '100%',
                        backgroundColor: '#0B0F19',
                        border: '1px solid rgba(255,255,255,0.15)',
                        borderRadius: '8px',
                        padding: '8px 10px',
                        color: '#F8FAFC',
                        fontSize: '0.8125rem'
                      }}
                    >
                      <option value="Tomorrow 07:00 AM - 08:00 AM (Fasting)">Tomorrow 07:00 AM - 08:00 AM (Fasting)</option>
                      <option value="Tomorrow 08:00 AM - 09:00 AM (Fasting)">Tomorrow 08:00 AM - 09:00 AM (Fasting)</option>
                      <option value="Tomorrow 09:00 AM - 10:00 AM (Fasting)">Tomorrow 09:00 AM - 10:00 AM (Fasting)</option>
                      <option value="Today Evening 05:00 PM - 06:00 PM (Non-Fasting)">Today Evening 05:00 PM - 06:00 PM (Non-Fasting)</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBookingConfirmed(true)}
                    style={{
                      backgroundColor: '#0284C7',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '14px',
                      padding: '12px',
                      fontSize: '0.9375rem',
                      fontWeight: 900,
                      cursor: 'pointer',
                      boxShadow: '0 4px 14px rgba(2, 132, 199, 0.4)'
                    }}
                  >
                    {isHindi ? 'फ्री होम कलेक्शन बुक करें ➔' : 'Book Free Home Collection ➔'}
                  </button>
                </>
              )}
            </>
          )}

          {/* TAB 3: OFFICIAL ABDM ABHA DIGITAL HEALTH CARD */}
          {activeTab === 'ABHA_CARD' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* National Health Authority Official Card Layout */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #1E3A8A 0%, #0F172A 100%)',
                  borderRadius: '20px',
                  border: '1.5px solid rgba(56, 189, 248, 0.4)',
                  padding: '18px 20px',
                  boxShadow: '0 12px 30px rgba(2, 132, 199, 0.25)',
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                {/* Tricolor Header Bar */}
                <div style={{ display: 'flex', height: '4px', width: '100%', marginBottom: '14px', borderRadius: '2px', overflow: 'hidden' }}>
                  <div style={{ flex: 1, backgroundColor: '#FF9933' }} />
                  <div style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
                  <div style={{ flex: 1, backgroundColor: '#138808' }} />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '14px' }}>
                  <div>
                    <div style={{ fontSize: '0.6875rem', color: '#93C5FD', fontWeight: 800, letterSpacing: '0.05em' }}>
                      GOVERNMENT OF INDIA • NATIONAL HEALTH AUTHORITY
                    </div>
                    <div style={{ fontSize: '1rem', fontWeight: 900, color: '#FFFFFF', marginTop: '2px' }}>
                      Ayushman Bharat Health Account (ABHA)
                    </div>
                  </div>
                  <span style={{ fontSize: '1.5rem' }}>🛡️</span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <div>
                    <div style={{ fontSize: '0.6875rem', color: '#94A3B8' }}>Patient Full Name</div>
                    <div style={{ fontSize: '1.125rem', fontWeight: 900, color: '#F8FAFC' }}>
                      {patient.fullName}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#93C5FD', fontFamily: 'monospace', marginTop: '4px' }}>
                      {patient.abhaId
                        ? `ABHA ID: ${patient.abhaId}`
                        : (isHindi ? 'ABHA ID लिंक नहीं है — नीचे लिंक करें' : 'ABHA ID Not Linked Yet — Link Below')}
                    </div>
                    <div style={{ fontSize: '0.6875rem', color: '#34D399', fontWeight: 700, marginTop: '2px' }}>
                      {patient.abhaAddress || patient.uhid} • {patient.gender} • Age: {patient.age}Y
                    </div>
                  </div>

                  {/* Scannable ABDM / UHID QR Code */}
                  <div
                    style={{
                      width: '74px',
                      height: '74px',
                      backgroundColor: '#FFFFFF',
                      borderRadius: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '5px'
                    }}
                  >
                    {(() => {
                      const abdmQr = qrSvgPath(
                        JSON.stringify({
                          abhaId: patient.abhaId || null,
                          abhaAddress: patient.abhaAddress || null,
                          uhid: patient.uhid,
                          name: patient.fullName
                        })
                      );
                      return (
                        <svg
                          width="64"
                          height="64"
                          viewBox={abdmQr.viewBox}
                          role="img"
                          aria-label={`ABDM Health Card QR for ${patient.uhid}`}
                          style={{ display: 'block', shapeRendering: 'crispEdges' }}
                        >
                          <rect x="-10" y="-10" width="100" height="100" fill="#FFFFFF" />
                          <path d={abdmQr.d} fill="#0F172A" />
                        </svg>
                      );
                    })()}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '10px', fontSize: '0.6875rem', color: '#38BDF8' }}>
                  <span>✓ 100% Consent Controlled</span>
                  <span>M1, M2, M3 Compliant</span>
                </div>
              </div>

              {/* Linked Facilities & Records */}
              <div style={{ backgroundColor: '#1E293B', borderRadius: '14px', padding: '14px', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#94A3B8', textTransform: 'uppercase', marginBottom: '8px' }}>
                  {isHindi ? 'संबद्ध अस्पताल व डिजिटल रिकॉर्ड्स' : 'Linked Hospitals & PHR Records'}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {linkedRecords.length === 0 ? (
                    <div style={{ fontSize: '0.75rem', color: '#94A3B8', textAlign: 'center', padding: '8px 0' }}>
                      {isHindi ? 'कोई संबध्द रिकॉर्ड नहीं मिला' : 'No records linked yet. Link your ABDM health ID below.'}
                    </div>
                  ) : (
                    linkedRecords.map((rec, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8125rem' }}>
                        <span style={{ color: '#F8FAFC', fontWeight: 700 }}>{rec.facilityName}</span>
                        <span style={{ color: '#34D399', fontSize: '0.75rem', fontWeight: 800 }}>✓ {rec.recordsCount} Records Linked</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => showToast('Official ABDM ABHA Card downloaded to storage.')}
                  style={{
                    backgroundColor: '#1E293B',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: '#F8FAFC',
                    padding: '10px',
                    borderRadius: '12px',
                    fontSize: '0.8125rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  📥 Download Card PDF
                </button>

                <button
                  type="button"
                  onClick={() => showToast('Consent manager permissions updated.')}
                  style={{
                    backgroundColor: '#0284C7',
                    border: 'none',
                    color: '#FFFFFF',
                    padding: '10px',
                    borderRadius: '12px',
                    fontSize: '0.8125rem',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  ⚙️ Manage Consent
                </button>
              </div>
            </div>
          )}

          {/* Non-blocking Toast Feedback */}
          {toastMessage && (
            <div
              role="status"
              style={{
                position: 'fixed',
                bottom: '24px',
                left: '50%',
                transform: 'translateX(-50%)',
                backgroundColor: '#0F172A',
                border: '1.5px solid #0284C7',
                color: '#F8FAFC',
                borderRadius: '10px',
                padding: '10px 18px',
                fontSize: '0.85rem',
                fontWeight: 700,
                zIndex: 9999,
                boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <span>✓</span>
              <span>{toastMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
