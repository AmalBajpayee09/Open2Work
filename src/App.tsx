import { useEffect, useState } from 'react';
import { api, tryRefreshSession } from './lib/api';
import type { AccountRole, User } from './shared/types';
import { AuthViews, type AuthMode } from './components/AuthViews';
import { DashboardShell } from './components/DashboardShell';
import { LandingPage } from './components/LandingPage';
import { OnboardingFlow } from './components/OnboardingFlow';

type AppView = 'landing' | 'auth' | 'onboarding' | 'dashboard';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<AppView>('landing');
  const [authMode, setAuthMode] = useState<AuthMode>('register');
  const [defaultRole, setDefaultRole] = useState<AccountRole>('job_seeker');
  const [localVerificationToken, setLocalVerificationToken] = useState<string | undefined>(undefined);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    tryRefreshSession()
      .then((session) => {
        if (session) {
          setUser(session.user);
          setView(session.user.onboardingCompleted ? 'dashboard' : 'onboarding');
        } else if (autostart) {
          setAuthMode('register');
          setView('auth');
        }
      })
      .finally(() => setBooting(false));
  }, []);

  const handleAuthenticated = (authedUser: User, verificationToken?: string) => {
    setUser(authedUser);
    setLocalVerificationToken(verificationToken);
    setView(authedUser.onboardingCompleted ? 'dashboard' : 'onboarding');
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
        defaultRole={defaultRole}
        onAuthenticated={handleAuthenticated}
        onBackToLanding={() => setView('landing')}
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
        onBackToLanding={() => setView('landing')}
      />
    );
  }

  return (
    <LandingPage
      isAuthenticated={Boolean(user)}
      onNavigateAuth={(mode, role) => {
        setAuthMode(mode);
        if (role) setDefaultRole(role);
        setView('auth');
      }}
      onEnterDashboard={() => setView('dashboard')}
    />
  );
}
