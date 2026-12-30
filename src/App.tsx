import { RolePreview } from './components/HiringRoom';
import { useEffect, useState } from 'react';
import { api, tryRefreshSession } from './lib/api';
import type { User } from './shared/types';
import { AuthViews, type AuthMode } from './components/AuthViews';
import { DashboardShell } from './components/DashboardShell';
import { LandingPage } from './components/LandingPage';
import { OnboardingFlow } from './components/OnboardingFlow';

type AppView = 'landing' | 'auth' | 'onboarding' | 'dashboard';

export default function App() {
  const query = new URLSearchParams(window.location.search);
  const role = query.get('role');
  const hiring = query.has('hiring') || Boolean(role);
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<AppView>('landing');
  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [localVerificationToken, setLocalVerificationToken] = useState<string | undefined>(undefined);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    tryRefreshSession()
      .then((session) => {
        if (session) {
          setUser(session.user);
          setView(hiring || session.user.onboardingCompleted ? 'dashboard' : 'onboarding');
        } else if (autostart || query.has("hiring")) {
          setAuthMode('register');
          setView('auth');
        }
      })
      .finally(() => setBooting(false));
  }, []);

  const handleAuthenticated = (authedUser: User, verificationToken?: string) => {
    setUser(authedUser);
    setLocalVerificationToken(verificationToken);
    setView(hiring || authedUser.onboardingCompleted ? 'dashboard' : 'onboarding');
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setView('landing');
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#081016] text-slate-300 flex items-center justify-center">
        <span className="text-sm font-medium text-slate-400">Loading Open2Work.ai...</span>
      </div>
    );
  }

  if (view === 'auth') {
    return (
      <AuthViews
        initialMode={authMode}
        onAuthenticated={handleAuthenticated}
        onBackToLanding={() => { if (hiring) window.history.replaceState(null, '', '/'); setView('landing'); }}
      />
    );
  }

  if (view === 'onboarding' && user) {
    return (
      <OnboardingFlow
        user={user}
        localVerificationToken={localVerificationToken}
        onComplete={(updatedUser) => {
          setUser(updatedUser);
          setView('dashboard');
        }}
      />
    );
  }

  if (view === 'dashboard' && user) {
    return (
      <DashboardShell
        user={user}
        onUserUpdated={setUser}
        onLogout={handleLogout}
        onBackToLanding={() => { if (hiring) window.history.replaceState(null, '', '/'); setView('landing'); }}
      />
    );
  }

  if (role && !user) {
    return <RolePreview code={role} onStart={() => { setAuthMode('register'); setView('auth'); }} />;
  }

  return (
    <LandingPage
      isAuthenticated={Boolean(user)}
      onNavigateAuth={(mode) => {
        setAuthMode(mode);
        setView('auth');
      }}
      onEnterDashboard={() => setView('dashboard')}
    />
  );
}
