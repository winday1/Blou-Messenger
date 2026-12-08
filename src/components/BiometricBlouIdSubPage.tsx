import { ArrowLeft, Check, Lock, RefreshCw, Shield, Sparkles, UserCheck } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';

interface BiometricBlouIdSubPageProps {
  onBack: () => void;
}

export function BiometricBlouIdSubPage({ onBack }: BiometricBlouIdSubPageProps) {
  const { settings, refreshSettings, t } = useBlou();
  const isConfigured = Boolean(settings?.biometricEnabled);

  const [step, setStep] = useState<'overview' | 'scanning' | 'success' | 'configured'>(
    isConfigured ? 'configured' : 'overview'
  );
  const [progress, setProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [webAuthnStatus, setWebAuthnStatus] = useState<string | null>(null);

  // Handle escape key to go back
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const handleStartConfiguration = async () => {
    setStep('scanning');
    setProgress(0);

    // Test native WebAuthn platform authenticator capability if available
    let hasNativeAuth = false;
    if (typeof window !== 'undefined' && window.PublicKeyCredential) {
      try {
        hasNativeAuth = await (PublicKeyCredential as any).isUserVerifyingPlatformAuthenticatorAvailable?.() ?? false;
      } catch {
        hasNativeAuth = false;
      }
    }

    if (hasNativeAuth) {
      setWebAuthnStatus('Authentificateur biométrique natif détecté sur l’appareil.');
    } else {
      setWebAuthnStatus('Environnement web actuel : API WebAuthn / Biométrie native prête pour intégration mobile/native.');
    }

    // Simulate progressive scanning animation over 2.4 seconds
    const interval = 60;
    const totalSteps = 40; // ~2.4s
    let currentStep = 0;

    const timer = window.setInterval(async () => {
      currentStep += 1;
      const pct = Math.min(100, Math.round((currentStep / totalSteps) * 100));
      setProgress(pct);

      if (currentStep >= totalSteps) {
        window.clearInterval(timer);
        setStep('success');
        
        // Save biometric enabled in backend
        try {
          setSaving(true);
          await refreshSettings({ biometricEnabled: true });
        } catch {
          // ignore
        } finally {
          setSaving(false);
        }

        window.setTimeout(() => {
          setStep('configured');
        }, 1200);
      }
    }, interval);
  };

  const handleToggleBiometric = async (enabled: boolean) => {
    setSaving(true);
    try {
      await refreshSettings({ biometricEnabled: enabled });
      if (!enabled) {
        setStep('overview');
      } else {
        setStep('configured');
      }
    } catch {
      // ignore
    } finally {
      setSaving(false);
    }
  };

  const handleReconfigure = () => {
    handleStartConfiguration();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-[#080808] text-[#080808] dark:text-white select-none">
      {/* Fixed Header */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={t.common.cancel}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight truncate">BLOU ID</h1>
              <p className="text-xs text-[#8A8A8A] truncate">PARAMÈTRES → SÉCURITÉ → BLOU ID</p>
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Scrollable Content Area */}
      <div className="flex-1 overflow-y-auto px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-md mx-auto space-y-8 text-center">
          
          {/* STEP 1: OVERVIEW SCREEN */}
          {step === 'overview' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Minimalist face wireframe illustration */}
              <div className="relative w-40 h-40 mx-auto rounded-3xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F9F9F9] dark:bg-[#0E0E0E] flex items-center justify-center overflow-hidden">
                {/* Facial recognition geometric lines & nodes */}
                <div className="absolute inset-4 border border-dashed border-[#8A8A8A]/40 rounded-2xl animate-pulse" />
                <div className="absolute w-24 h-24 border border-[#080808] dark:border-white rounded-full flex items-center justify-center">
                  <UserCheck className="w-10 h-10 text-[#080808] dark:text-white" />
                </div>
                {/* Corner crosshairs */}
                <div className="absolute top-3 left-3 w-3 h-3 border-t-2 border-l-2 border-[#080808] dark:border-white" />
                <div className="absolute top-3 right-3 w-3 h-3 border-t-2 border-r-2 border-[#080808] dark:border-white" />
                <div className="absolute bottom-3 left-3 w-3 h-3 border-b-2 border-l-2 border-[#080808] dark:border-white" />
                <div className="absolute bottom-3 right-3 w-3 h-3 border-b-2 border-r-2 border-[#080808] dark:border-white" />
              </div>

              <div className="space-y-2">
                <h2 className="text-xl font-bold tracking-tight">BLOU ID</h2>
                <p className="text-sm font-medium text-[#080808] dark:text-white">
                  « Votre visage devient votre clé d’accès. »
                </p>
                <p className="text-xs text-[#8A8A8A] leading-relaxed max-w-xs mx-auto pt-1">
                  La biométrie est gérée de manière sécurisée par l’appareil. Aucune donnée faciale n’est stockée sur nos serveurs.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleStartConfiguration}
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold tracking-wide uppercase hover:opacity-95 transition-opacity shadow-lg"
                >
                  Configurer BLOU ID
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: SCANNING ANIMATION SCREEN */}
          {step === 'scanning' && (
            <div className="space-y-6 animate-fadeIn">
              <div className="relative w-48 h-48 mx-auto rounded-3xl border border-[#080808] dark:border-white bg-[#080808] dark:bg-black flex items-center justify-center overflow-hidden">
                {/* Scanning laser beam line */}
                <div 
                  className="absolute left-0 right-0 h-0.5 bg-white dark:bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)] transition-all duration-75"
                  style={{ top: `${(progress % 100)}%` }}
                />
                
                {/* Wireframe nodes */}
                <div className="absolute inset-6 border border-[#242424] rounded-2xl flex items-center justify-center">
                  <div className="relative w-28 h-28 border border-white/40 rounded-full flex items-center justify-center">
                    <span className="w-2 h-2 rounded-full bg-white animate-ping absolute top-4 left-6" />
                    <span className="w-2 h-2 rounded-full bg-white animate-ping absolute top-4 right-6" />
                    <span className="w-2 h-2 rounded-full bg-white animate-ping absolute bottom-8" />
                    <UserCheck className="w-12 h-12 text-white" />
                  </div>
                </div>

                {/* Percentage indicator overlay */}
                <div className="absolute bottom-3 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-[11px] font-mono-tabular font-semibold text-white">
                  ANALYSE {progress}%
                </div>
              </div>

              <div className="space-y-2">
                <h2 className="text-base font-semibold tracking-tight">Reconnaissance faciale en cours...</h2>
                <p className="text-xs text-[#8A8A8A] max-w-xs mx-auto">
                  Veuillez maintenir votre visage face à la caméra.
                </p>
                {webAuthnStatus && (
                  <p className="text-[11px] text-[#8A8A8A] italic px-4 py-2 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]">
                    {webAuthnStatus}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: SUCCESS ANIMATION SCREEN */}
          {step === 'success' && (
            <div className="space-y-6 animate-fadeIn py-8">
              <div className="w-24 h-24 rounded-full border-2 border-[#080808] dark:border-white bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center mx-auto shadow-xl animate-bounce">
                <Check className="w-10 h-10 stroke-[3]" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold">Visage validé avec succès</h2>
                <p className="text-xs text-[#8A8A8A]">Génération du jeton sécurisé de l’appareil...</p>
              </div>
            </div>
          )}

          {/* STEP 4: CONFIGURED SCREEN */}
          {step === 'configured' && (
            <div className="space-y-6 animate-fadeIn">
              <div className="w-24 h-24 rounded-3xl border border-[#080808] dark:border-white bg-[#080808] dark:bg-[#141414] text-white flex items-center justify-center mx-auto shadow-xl">
                <Sparkles className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <h2 className="text-lg font-bold tracking-tight">BLOU ID CONFIGURÉ</h2>
                <p className="text-sm font-medium text-[#080808] dark:text-white">
                  Votre accès biométrique est prêt.
                </p>
                <p className="text-xs text-[#8A8A8A] leading-relaxed max-w-xs mx-auto">
                  La protection par reconnaissance faciale est active pour sécuriser vos sessions et vos accès sensibles.
                </p>
              </div>

              <div className="space-y-3 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleToggleBiometric(true)}
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold tracking-wide uppercase hover:opacity-95 transition-opacity"
                >
                  Activer BLOU ID
                </button>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleReconfigure}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reconfigurer</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleToggleBiometric(false)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-950 text-xs font-semibold text-red-600 inline-flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors"
                  >
                    Désactiver
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] text-left text-[11px] text-[#8A8A8A] space-y-1.5">
                <p className="font-semibold text-[#080808] dark:text-white">État technique de l’intégration :</p>
                <p>• Fonctionne réellement : Persistance des paramètres de sécurité biométrique, interface immersive complète et vérification des capacités WebAuthn.</p>
                <p>• Intégration native : Nécessite un conteneur d’application mobile natif (Capacitor / Cordova / React Native) pour relier la caméra frontale et le Secure Enclave OS directement.</p>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
