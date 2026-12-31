import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider, EffectIntensityProvider } from '@docsearch/ui-kit';
import { CompanyShell } from './components/CompanyShell.js';
import { FounderLogin, type FounderAuthUser } from './components/auth/FounderLogin.js';
import '../../../packages/ui-kit/src/styles/themes.css';
import '../../../packages/ui-kit/src/styles/base.css';
import { secureFetch } from './services/api-client.js';

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<FounderAuthUser | null>(() => {
    if (typeof window !== 'undefined') {
      // Check if token was dispatched from Landing Page or Partner Portal SSO Login
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const tokenParam = urlParams.get('token') || urlParams.get('sso_token');
        if (tokenParam) {
          localStorage.setItem('docsearch_company_token', tokenParam);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      } catch (e) {
        console.error('Error parsing token param:', e);
      }

      // Check existing local storage
      const stored = localStorage.getItem('docsearch_company_founder_auth');
      const token = localStorage.getItem('docsearch_company_token');
      if (stored && token && token.includes('.')) {
        try {
          return JSON.parse(stored);
        } catch (e) {}
      }
    }
    return null;
  });

  // Cryptographically verify session with central API gateway & sync SSO
  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const verifySession = (token: string) => {
      if (!token || !token.includes('.')) return;
      secureFetch('/api/v1/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
        .then((res) => res.json())
        .then((json) => {
          if (json.success && json.data) {
            const verifiedUser: FounderAuthUser = {
              name: `${json.data.firstName || ''} ${json.data.lastName || ''}`.trim() || json.data.email,
              email: json.data.email,
              role: json.data.roles?.[0] || 'SUPER_ADMIN',
              roleTitle: `${json.data.roles?.[0] || 'Executive'} (Verified Session)`,
              clearanceLevel: 'Executive Access'
            };
            setCurrentUser(verifiedUser);
            localStorage.setItem('docsearch_company_founder_auth', JSON.stringify(verifiedUser));

            // Broadcast SSO session to Unified Gateway Hub
            if (window.parent && window.parent !== window) {
              window.parent.postMessage({
                type: 'DOCSEARCH_SSO_SYNC',
                token,
                user: verifiedUser,
                origin: window.location.origin
              }, '*');
            }
          } else {
            localStorage.removeItem('docsearch_company_token');
            localStorage.removeItem('docsearch_company_founder_auth');
            localStorage.removeItem('docsearch_company_session');
            setCurrentUser(null);
          }
        })
        .catch(() => {});
    };

    const curToken = localStorage.getItem('docsearch_company_token');
    if (curToken) {
      verifySession(curToken);
    }

    // Listen for SSO credentials from Unified Gateway Hub
    const handleSsoMessage = (e: MessageEvent) => {
      if (e.data?.type === 'DOCSEARCH_SSO_CREDENTIALS' && e.data.token) {
        const storedToken = localStorage.getItem('docsearch_company_token');
        if (!storedToken || storedToken !== e.data.token) {
          localStorage.setItem('docsearch_company_token', e.data.token);
          verifySession(e.data.token);
        }
      }
    };
    window.addEventListener('message', handleSsoMessage);

    // Request SSO credentials from Unified Gateway Hub if embedded
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'DOCSEARCH_SSO_INIT', origin: window.location.origin }, '*');
    }

    return () => {
      window.removeEventListener('message', handleSsoMessage);
    };
  }, []);

  const handleLogin = (user: FounderAuthUser) => {
    setCurrentUser(user);
    localStorage.setItem('docsearch_company_founder_auth', JSON.stringify(user));

    const token = localStorage.getItem('docsearch_company_token');
    if (typeof window !== 'undefined' && window.parent && window.parent !== window && token) {
      window.parent.postMessage({
        type: 'DOCSEARCH_SSO_SYNC',
        token,
        user,
        origin: window.location.origin
      }, '*');
    }
  };

  const handleLogout = async () => {
    try {
      const token = localStorage.getItem('docsearch_company_token');
      if (token) {
        await secureFetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          }
        });
      }
    } catch (e) {
      console.error('Logout error:', e);
    } finally {
      setCurrentUser(null);
      localStorage.removeItem('docsearch_company_founder_auth');
      localStorage.removeItem('docsearch_company_token');
      localStorage.removeItem('docsearch_company_session');

      if (typeof window !== 'undefined') {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'DOCSEARCH_SSO_LOGOUT', origin: window.location.origin }, '*');
        }
      }
    }
  };

  return (
    <ThemeProvider>
      {currentUser ? (
        <CompanyShell currentUser={currentUser} onLogout={handleLogout} />
      ) : (
        <EffectIntensityProvider initialIntensity="command">
          <FounderLogin onLoginSuccess={handleLogin} />
        </EffectIntensityProvider>
      )}
    </ThemeProvider>
  );
};

const rootElement = document.getElementById('root');

if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
