import { Lock } from 'lucide-react';
import React, { useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { BlouIdModal } from './components/BlouIdModal';
import { CallOverlay } from './components/CallOverlay';
import { ChatsSection } from './components/ChatsSection';
import { CirclesSection } from './components/CirclesSection';
import { LiveSection } from './components/live/LiveSection';
import { ProfileSection } from './components/ProfileSection';
import { SplashScreen } from './components/SplashScreen';
import { BlouProvider, useBlou } from './context/BlouContext';
import { apiFetch } from './services/api';

function BlouAppContent() {
  const {
    user,
    activeSection,
    selectedBlouIdUsername,
    setSelectedBlouIdUsername,
    appLocked,
    setAppLocked,
    authInitializing,
  } = useBlou();

  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  if (authInitializing) {
    return (
      <div className="h-dvh w-full flex items-center justify-center bg-white dark:bg-[#080808] text-[#080808] dark:text-white select-none">
        <div className="text-center space-y-3">
          <h1 className="font-billabong text-4xl">BLOU</h1>
          <div className="w-5 h-5 border-2 border-[#080808] dark:border-white border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (appLocked) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center bg-white dark:bg-[#080808] text-[#080808] dark:text-white p-6">
        <div className="w-full max-w-xs space-y-5 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-billabong text-3xl">BLOU</h1>
            <p className="text-xs text-[#8A8A8A] mt-1">Application verrouillée. Saisissez votre code PIN.</p>
          </div>
          {pinError && <p className="text-xs text-red-600">{pinError}</p>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPinError(null);
              const res = await apiFetch<{ valid: boolean }>('/api/settings/verify-pin', {
                method: 'POST',
                body: JSON.stringify({ pin: pinAttempt }),
              });
              if (res.valid) {
                setAppLocked(false);
                setPinAttempt('');
              } else {
                setPinError('Code PIN incorrect.');
              }
            }}
            className="space-y-3"
          >
            <input
              type="password"
              maxLength={6}
              value={pinAttempt}
              onChange={(e) => setPinAttempt(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="w-full px-4 py-2.5 text-center font-mono-tabular text-lg tracking-[0.4em] rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
            >
              Déverrouiller
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      <AppShell>
        {activeSection === 'chats' && <ChatsSection />}
        {activeSection === 'circles' && <CirclesSection />}
        {activeSection === 'live' && <LiveSection />}
        {activeSection === 'profile' && <ProfileSection />}
      </AppShell>

      {selectedBlouIdUsername && (
        <BlouIdModal username={selectedBlouIdUsername} onClose={() => setSelectedBlouIdUsername(null)} />
      )}

      <CallOverlay />
    </>
  );
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <BlouProvider>
      <BlouAppContent />
      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}
    </BlouProvider>
  );
}
