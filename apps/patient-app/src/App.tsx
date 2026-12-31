import React, { useState, useEffect } from 'react';
import { type Language, PATIENT_LANGUAGE_OPTIONS } from './i18n.js';
import { patientApiService, type PatientProfile } from './services/patient-api.js';
import { PatientLoginScreen } from './components/PatientLoginScreen.js';
import { PatientHomeScreen } from './components/PatientHomeScreen.js';
import { MyTokenQueueScreen } from './components/MyTokenQueueScreen.js';
import { MeriParchiScreen } from './components/MeriParchiScreen.js';
import { DawaReminderScreen } from './components/DawaReminderScreen.js';
import { VideoConsultationScreen } from './components/VideoConsultationScreen.js';
import { PatientProfileScreen } from './components/PatientProfileScreen.js';
import { BookOpdModal } from './components/BookOpdModal.js';
import { MeritDoctorMarketplaceScreen } from './components/MeritDoctorMarketplaceScreen.js';
import { DoctorHealthReelsScreen } from './components/DoctorHealthReelsScreen.js';
import { nativeBridge } from './services/native-bridge.js';
import { secureFetch } from './utils/secure-fetch.js';

export type PatientScreen = 'HOME' | 'QUEUE' | 'PARCHI' | 'DAWA' | 'VIDEO' | 'BOOK' | 'PROFILE' | 'MARKETPLACE' | 'PLUS' | 'REELS';

export const App: React.FC = () => {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('docsearch_patient_lang');
      if (saved && ['hi', 'en', 'mr', 'bn', 'ta', 'te'].includes(saved)) {
        return saved as Language;
      }
    } catch {}
    return 'hi';
  });
  const [currentPatient, setCurrentPatient] = useState<PatientProfile | null>(null);
  const [activeScreen, setActiveScreen] = useState<PatientScreen>('HOME');
  const [selectedReelId, setSelectedReelId] = useState<string | undefined>(undefined);
  const [showBookModal, setShowBookModal] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [basementSimulated, setBasementSimulated] = useState(false);
  const [showSyncReconnectToast, setShowSyncReconnectToast] = useState(false);

  const triggerHaptic = (ms = 12) => {
    void nativeBridge.triggerHaptic(ms);
  };

  useEffect(() => {
    void nativeBridge.hideSplashScreen();
    void nativeBridge.configureStatusBar(true);

    const unregisterBack = nativeBridge.registerHardwareBackButton(() => {
      setActiveScreen((prev) => {
        if (prev !== 'HOME') {
          return 'HOME';
        }
        return prev;
      });
    });

    return () => {
      unregisterBack();
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setShowSyncReconnectToast(true);
      triggerHaptic(20);
      const timer = setTimeout(() => setShowSyncReconnectToast(false), 4500);
      return () => clearTimeout(timer);
    };
    const handleOffline = () => {
      setIsOffline(true);
      triggerHaptic(30);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const effectiveOffline = isOffline || basementSimulated;

  useEffect(() => {
    // Check for Cross-Portal SSO token (e.g. from Master Gateway Hub or Partner Portal)
    const checkSso = async () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const ssoToken = urlParams.get('token') || urlParams.get('sso_token');
        if (ssoToken) {
          sessionStorage.setItem('docsearch_patient_token', ssoToken);
          localStorage.removeItem('docsearch_patient_token');
          window.history.replaceState({}, document.title, window.location.pathname);

          // Verify with central API gateway
          const res = await secureFetch('/api/v1/auth/me', {
            headers: { 'Authorization': `Bearer ${ssoToken}` }
          });
          const json = await res.json().catch(() => null);
          if (res.ok && json?.success && json?.data) {
            const rawFullName = `${json.data.firstName || ''} ${json.data.lastName || ''}`.trim() || json.data.email?.split('@')[0] || 'Patient User';
            const ssoProfile: PatientProfile = {
              id: json.data.id || 'PAT-SSO-USER',
              uhid: json.data.uhid || `UHID-${(json.data.id || '999').slice(0, 8).toUpperCase()}`,
              fullName: rawFullName,
              age: json.data.age || 32,
              gender: json.data.gender || 'OTHER',
              phone: json.data.phone || '9876543210',
              bloodGroup: json.data.bloodGroup || 'B+',
              allergies: [],
              activeToken: null
            };
            patientApiService.setPatient(ssoProfile);
            setCurrentPatient(ssoProfile);
            return;
          }
        }
      } catch (err) {
        console.warn('Patient SSO handshake notice:', err);
      }

      const p = patientApiService.getCurrentPatient();
      if (p) {
        setCurrentPatient(p);
      }
    };

    void checkSso();

    // Listen for SSO credentials if embedded inside Unified Gateway Hub
    const handleSsoMessage = (e: MessageEvent) => {
      if (e.data?.type === 'DOCSEARCH_SSO_CREDENTIALS' && e.data.token) {
        sessionStorage.setItem('docsearch_patient_token', e.data.token);
        localStorage.removeItem('docsearch_patient_token');
        void checkSso();
      }
    };
    window.addEventListener('message', handleSsoMessage);

    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'DOCSEARCH_SSO_INIT', origin: window.location.origin }, '*');
    }

    return () => {
      window.removeEventListener('message', handleSsoMessage);
    };
  }, []);

  const handleLanguageToggle = (explicitLang?: Language) => {
    triggerHaptic(8);
    setLanguage((prev) => {
      let next: Language;
      if (explicitLang) {
        next = explicitLang;
      } else {
        const idx = PATIENT_LANGUAGE_OPTIONS.findIndex((o) => o.code === prev);
        next = PATIENT_LANGUAGE_OPTIONS[(idx + 1) % PATIENT_LANGUAGE_OPTIONS.length]?.code || 'hi';
      }
      try {
        localStorage.setItem('docsearch_patient_lang', next);
      } catch {}
      return next;
    });
  };

  const handleLogout = () => {
    triggerHaptic(15);
    patientApiService.setPatient(null);
    setCurrentPatient(null);
    setActiveScreen('HOME');
  };

  const navigateToScreen = (screen: PatientScreen) => {
    triggerHaptic(10);
    setActiveScreen(screen);
  };

  if (!currentPatient) {
    return (
      <div style={{ maxWidth: '480px', margin: '0 auto', minHeight: '100vh', backgroundColor: '#0B0F19', position: 'relative' }}>
        {effectiveOffline && (
          <div
            style={{
              background: 'linear-gradient(135deg, #78350F 0%, #B45309 100%)',
              color: '#FEF3C7',
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.8125rem',
              fontWeight: 700,
              borderBottom: '1px solid rgba(251, 191, 36, 0.4)',
              position: 'sticky',
              top: 0,
              zIndex: 200
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '1.2rem' }}>📶🚫</span>
              <div>
                <div style={{ fontWeight: 800 }}>
                  {language === 'hi' ? 'अस्पताल बेसमेंट मोड सक्रिय (Offline Vault)' : 'Hospital Basement Mode Active (Offline Vault)'}
                </div>
                <div style={{ fontSize: '0.6875rem', opacity: 0.9, fontWeight: 500 }}>
                  {language === 'hi' ? 'टोकन, क्यूआर पास और पर्चे सुरक्षित ऑफलाइन तिजोरी में उपलब्ध हैं' : 'Token pass & prescriptions 100% available offline'}
                </div>
              </div>
            </div>
            {basementSimulated && (
              <button
                type="button"
                onClick={() => setBasementSimulated(false)}
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  border: '1px solid rgba(255, 255, 255, 0.4)',
                  color: '#FFFFFF',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  fontSize: '0.6875rem',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {language === 'hi' ? 'ऑनलाइन' : 'Online'}
              </button>
            )}
          </div>
        )}
        <PatientLoginScreen
          language={language}
          onLanguageToggle={handleLanguageToggle}
          onLoginSuccess={(p) => {
            patientApiService.setPatient(p);
            setCurrentPatient(p);
            setActiveScreen('HOME');
          }}
        />
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '480px', margin: '0 auto', minHeight: '100vh', backgroundColor: '#0B0F19', boxShadow: '0 0 40px rgba(0,0,0,0.8)', position: 'relative', paddingBottom: '74px', boxSizing: 'border-box' }}>
      {/* Hospital Basement / Offline Vault Sticky Banner */}
      {effectiveOffline && (
        <div
          style={{
            background: 'linear-gradient(135deg, #78350F 0%, #B45309 100%)',
            color: '#FEF3C7',
            padding: '10px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.8125rem',
            fontWeight: 700,
            borderBottom: '1px solid rgba(251, 191, 36, 0.4)',
            position: 'sticky',
            top: 0,
            zIndex: 200,
            boxShadow: '0 4px 16px rgba(180, 83, 9, 0.35)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '1.2rem' }}>📶🚫</span>
            <div>
              <div style={{ fontWeight: 800 }}>
                {language === 'hi' ? 'अस्पताल बेसमेंट मोड सक्रिय (Offline Vault)' : 'Hospital Basement Mode Active (Offline Vault)'}
              </div>
              <div style={{ fontSize: '0.6875rem', opacity: 0.9, fontWeight: 500 }}>
                {language === 'hi'
                  ? 'टोकन, क्यूआर पास और पर्चे सुरक्षित ऑफलाइन तिजोरी में उपलब्ध हैं'
                  : 'Token pass, QR & prescriptions remain 100% available offline'}
              </div>
            </div>
          </div>
          {basementSimulated && (
            <button
              type="button"
              onClick={() => setBasementSimulated(false)}
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.2)',
                border: '1px solid rgba(255, 255, 255, 0.4)',
                color: '#FFFFFF',
                padding: '4px 8px',
                borderRadius: '8px',
                fontSize: '0.6875rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {language === 'hi' ? 'ऑनलाइन लौटें' : 'Go Online'}
            </button>
          )}
        </div>
      )}
      {activeScreen === 'HOME' && (
        <PatientHomeScreen
          language={language}
          onLanguageToggle={handleLanguageToggle}
          patient={currentPatient}
          onNavigate={(screen, extra) => {
            if (screen === 'BOOK') {
              setShowBookModal(true);
            } else if (screen === 'REELS') {
              setSelectedReelId(extra?.initialReelId);
              setActiveScreen('REELS');
            } else {
              setActiveScreen(screen);
            }
          }}
          onSelectPatient={(p) => setCurrentPatient(p)}
        />
      )}

      {activeScreen === 'REELS' && (
        <DoctorHealthReelsScreen
          language={language}
          initialReelId={selectedReelId}
          onBack={() => setActiveScreen('HOME')}
          onBookDoctor={() => {
            setShowBookModal(true);
          }}
        />
      )}

      {activeScreen === 'QUEUE' && (
        <MyTokenQueueScreen
          language={language}
          patient={currentPatient}
          onBack={() => setActiveScreen('HOME')}
        />
      )}

      {activeScreen === 'PARCHI' && (
        <MeriParchiScreen
          language={language}
          onBack={() => setActiveScreen('HOME')}
        />
      )}

      {activeScreen === 'DAWA' && (
        <DawaReminderScreen
          language={language}
          onBack={() => setActiveScreen('HOME')}
        />
      )}

      {activeScreen === 'VIDEO' && (
        <VideoConsultationScreen
          language={language}
          onBack={() => setActiveScreen('HOME')}
        />
      )}

      {activeScreen === 'PROFILE' && (
        <PatientProfileScreen
          language={language}
          onLanguageToggle={handleLanguageToggle}
          patient={currentPatient}
          onSelectPatient={(p) => setCurrentPatient(p)}
          onLogout={handleLogout}
          onBack={() => setActiveScreen('HOME')}
        />
      )}

      {activeScreen === 'MARKETPLACE' && (
        <MeritDoctorMarketplaceScreen
          language={language}
          patient={currentPatient}
          onBack={() => setActiveScreen('HOME')}
          onBookOpdSuccess={(updated) => setCurrentPatient(updated)}
          onLaunchVideoConsult={() => setActiveScreen('VIDEO')}
        />
      )}

      {/* Sticky Native Bottom Navigation Bar */}
      <nav
        style={{
          position: 'fixed',
          bottom: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          width: '100%',
          maxWidth: '480px',
          backgroundColor: '#0F172A',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          display: 'grid',
          gridTemplateColumns: 'repeat(6, 1fr)',
          padding: '8px 0',
          zIndex: 150,
          boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.6)'
        }}
      >
        <button
          type="button"
          onClick={() => navigateToScreen('HOME')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'HOME' ? '#38BDF8' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>🏠</span>
          <span>{language === 'hi' ? 'होम' : 'Home'}</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('REELS')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'REELS' ? '#F43F5E' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer',
            position: 'relative'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>🎬</span>
          <span>{language === 'hi' ? 'रील्स' : 'Reels'}</span>
          <span
            style={{
              position: 'absolute',
              top: '-2px',
              right: '12px',
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              backgroundColor: '#F43F5E'
            }}
          />
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('QUEUE')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'QUEUE' ? '#38BDF8' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer',
            position: 'relative'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>🎫</span>
          <span>{language === 'hi' ? 'टोकन' : 'Token'}</span>
          {currentPatient.activeToken && (
            <span
              style={{
                position: 'absolute',
                top: '-2px',
                right: '18px',
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                backgroundColor: '#10B981'
              }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('PARCHI')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'PARCHI' ? '#38BDF8' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>📄</span>
          <span>{language === 'hi' ? 'पर्ची' : 'Records'}</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('DAWA')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'DAWA' ? '#38BDF8' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>💊</span>
          <span>{language === 'hi' ? 'दवा' : 'Dawa'}</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToScreen('PROFILE')}
          style={{
            background: 'none',
            border: 'none',
            color: activeScreen === 'PROFILE' ? '#38BDF8' : '#94A3B8',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            fontSize: '0.6875rem',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          <span style={{ fontSize: '1.25rem' }}>👤</span>
          <span>{language === 'hi' ? 'प्रोफाइल' : 'Profile'}</span>
        </button>
      </nav>

      {/* Dynamic Network Sync Reconnection Floating Pill */}
      {showSyncReconnectToast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: '#064E3B',
            border: '1px solid #10B981',
            color: '#D1FAE5',
            padding: '8px 18px',
            borderRadius: '9999px',
            fontSize: '0.75rem',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            zIndex: 9999,
            boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
            letterSpacing: '0.2px'
          }}
        >
          <span style={{ fontSize: '0.9rem' }}>🟢</span>
          <span>
            {language === 'hi'
              ? 'इंटरनेट पुनः कनेक्ट हो गया • सभी पर्चे और टोकन सिंक हैं'
              : 'Back Online • Prescriptions & Live Token Synchronized'}
          </span>
        </div>
      )}

      {/* Book OPD Modal */}
      {showBookModal && (
        <BookOpdModal
          language={language}
          patient={currentPatient}
          onClose={() => setShowBookModal(false)}
          onSuccess={(updated) => {
            setCurrentPatient(updated);
            setShowBookModal(false);
            navigateToScreen('QUEUE');
          }}
        />
      )}
    </div>
  );
};
