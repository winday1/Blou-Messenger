import { createClient } from '@supabase/supabase-js';
import { ArrowLeft, CheckCircle2, ChevronRight, Eye, EyeOff, Globe, Lock, Mail } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { LANGUAGE_LABELS } from '../i18n/translations';
import { apiFetch } from '../services/api';
import type { UserProfile, UserSettings } from '../types/blou';
import { LanguagePickerPage } from './LanguagePickerPage';
import { hasSavedSignupDraft, RegistrationFlow } from './RegistrationFlow';

type AuthMode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';
type AuthSubPage = 'none' | 'language';

export function AuthScreen() {
  const { t, language, updateLanguage, completeLogin } = useBlou();
  const [mode, setMode] = useState<AuthMode>(() => (hasSavedSignupDraft() ? 'register' : 'login'));
  const [subPage, setSubPage] = useState<AuthSubPage>('none');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [serverCodeHint, setServerCodeHint] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [googleStatus, setGoogleStatus] = useState<{
    configured: boolean;
    supabaseUrl: string | null;
    supabaseAnonKey: string | null;
    appUrl?: string | null;
  }>({ configured: false, supabaseUrl: null, supabaseAnonKey: null, appUrl: null });

  // Login / recovery form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const urlError = hashParams.get('error_description') || hashParams.get('error') || searchParams.get('error_description') || searchParams.get('error');
    if (urlError) {
      setError('Lien invalide ou expiré. Utilise le code de vérification à 6 chiffres pour confirmer ton compte.');
      window.history.replaceState({}, '', window.location.pathname);
    }

    apiFetch<{ configured: boolean; supabaseUrl: string | null; supabaseAnonKey: string | null; appUrl?: string | null }>(
      '/api/auth/google-status'
    )
      .then((res) => {
        setGoogleStatus(res);
        // Handle Supabase OAuth callback hash if returning from Google
        if (res.configured && res.supabaseUrl && res.supabaseAnonKey && window.location.hash.includes('access_token=')) {
          const accessToken = hashParams.get('access_token');
          if (accessToken) {
            setLoading(true);
            apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>('/api/auth/supabase-sync', {
              method: 'POST',
              body: JSON.stringify({ accessToken }),
            })
              .then((authRes) => {
                window.history.replaceState({}, '', window.location.pathname);
                completeLogin(authRes.token, authRes.user, authRes.settings);
              })
              .catch((e) => setError(e.message))
              .finally(() => setLoading(false));
          }
        }
      })
      .catch(() => {});
  }, [completeLogin]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          deviceName: navigator.userAgent.slice(0, 60),
          platform: navigator.platform || 'Web',
        }),
      });
      completeLogin(res.token, res.user, res.settings);
    } catch (err: any) {
      if (err.data?.requiresVerification) {
        setMode('verify');
        setNotice('Votre compte doit être activé avec le code à 6 chiffres.');
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({
          email,
          code,
          deviceName: navigator.userAgent.slice(0, 60),
          platform: navigator.platform || 'Web',
        }),
      });
      completeLogin(res.token, res.user, res.settings);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ emailSent: boolean; previewCode?: string }>('/api/auth/resend-code', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      if (res.previewCode) setServerCodeHint(res.previewCode);
      setNotice('Nouveau code à 6 chiffres généré.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ emailSent: boolean; previewCode?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      if (res.previewCode) setServerCodeHint(res.previewCode);
      setNotice('Code de réinitialisation généré.');
      setMode('reset');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, code, newPassword }),
      });
      setNotice('Mot de passe mis à jour. Vous pouvez maintenant vous connecter.');
      setServerCodeHint(null);
      setMode('login');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    if (!googleStatus.configured || !googleStatus.supabaseUrl || !googleStatus.supabaseAnonKey) {
      setError(
        'Connexion Google via Supabase OAuth non configurée dans cet environnement : ajoutez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans .env.'
      );
      return;
    }
    const isLocalHost = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(window.location.origin);
    const safeRedirect = !isLocalHost ? window.location.origin : googleStatus.appUrl || undefined;
    const supabase = createClient(googleStatus.supabaseUrl, googleStatus.supabaseAnonKey);
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      ...(safeRedirect ? { options: { redirectTo: safeRedirect } } : {}),
    });
    if (oauthErr) setError(oauthErr.message);
  };

  if (mode === 'register') {
    return <RegistrationFlow onBackToLogin={() => setMode('login')} />;
  }

  return (
    <div className="h-dvh w-full flex flex-col bg-white dark:bg-[#080808] text-[#080808] dark:text-white">
      {/* Fixed Header with centered Billabong BLOU */}
      <header className="shrink-0 h-14 pt-safe px-4 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between bg-white dark:bg-[#080808]">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => setSubPage((prev) => (prev === 'language' ? 'none' : 'language'))}
            aria-label={t.profile.language}
            className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#080808] dark:hover:border-white transition-colors"
          >
            <Globe className="w-3.5 h-3.5 text-[#8A8A8A]" />
            <span>{LANGUAGE_LABELS[language]}</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#8A8A8A]" />
          </button>
        </div>

        <span className="font-billabong text-3xl text-[#080808] dark:text-white leading-none select-none">
          BLOU
        </span>

        <div className="min-w-[40px] min-h-[40px]" />
      </header>

      {subPage === 'language' ? (
        <LanguagePickerPage
          selectedLanguage={language}
          onSelect={async (codeChoice) => {
            await updateLanguage(codeChoice);
            setSubPage('none');
          }}
          onBack={() => setSubPage('none')}
        />
      ) : (
        /* Scrollable Auth Content */
        <main className="flex-1 overflow-y-auto px-4 py-6 flex items-start md:items-center justify-center">
        <div className="w-full max-w-md space-y-6">
          {/* Brand Logo + Slogan */}
          <div className="flex flex-col items-center text-center space-y-2">
            <img
              src="/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg"
              alt="Logo officiel BLOU"
              className="w-16 h-16 rounded-2xl object-cover border border-[#EAEAEA] dark:border-[#242424]"
            />
            <p className="text-sm text-[#8A8A8A]">{t.slogan}</p>
          </div>

          <div className="border border-[#EAEAEA] dark:border-[#242424] rounded-xl p-6 bg-white dark:bg-[#0E0E0E] space-y-5">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-semibold tracking-tight">
                {mode === 'login' && t.auth.loginTitle}
                {mode === 'verify' && t.auth.verifyTitle}
                {(mode === 'forgot' || mode === 'reset') && t.auth.forgotTitle}
              </h1>
              {mode !== 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {t.auth.backToLogin}
                </button>
              )}
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-lg bg-[#F5F5F5] dark:bg-[#161616] border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{notice}</span>
                </div>
                {serverCodeHint && (
                  <p className="font-mono-tabular text-sm font-semibold tracking-widest pt-1">
                    Code : {serverCodeHint}
                  </p>
                )}
              </div>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1.5">{t.auth.email}</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nom@exemple.com"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#8A8A8A]">{t.auth.password}</label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setMode('forgot');
                      }}
                      className="text-xs text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                    >
                      {t.auth.forgotPassword}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-10 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8A8A]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {loading ? t.common.loading : t.auth.signIn}
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[#EAEAEA] dark:border-[#242424]" />
                  <span className="px-3 text-xs text-[#8A8A8A]">ou</span>
                  <div className="flex-grow border-t border-[#EAEAEA] dark:border-[#242424]" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="w-full py-2.5 px-4 rounded-lg border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#141414] text-sm font-medium flex items-center justify-center gap-2 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] transition-colors"
                >
                  <Globe className="w-4 h-4" />
                  <span>{t.auth.continueWithGoogle}</span>
                </button>

                <p className="text-center text-xs text-[#8A8A8A] pt-1">
                  {t.auth.noAccount}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setMode('register');
                    }}
                    className="font-semibold text-[#080808] dark:text-white underline-offset-2 hover:underline"
                  >
                    {t.auth.createAccount}
                  </button>
                </p>
              </form>
            )}

            {mode === 'verify' && (
              <form onSubmit={handleVerifyEmail} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1">{t.auth.email}</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1">{t.auth.verifyCodeLabel}</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    pattern="\d{6}"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-3 py-2.5 text-center font-mono-tabular text-lg tracking-[0.4em] rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold"
                >
                  {loading ? t.common.loading : t.auth.verifyButton}
                </button>
                <button
                  type="button"
                  onClick={handleResendCode}
                  className="w-full py-2 text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                >
                  {t.auth.resendCode}
                </button>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1">{t.auth.email}</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold"
                >
                  {loading ? t.common.loading : t.auth.resendCode}
                </button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1">{t.auth.verifyCodeLabel}</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    className="w-full px-3 py-2 text-center font-mono-tabular tracking-[0.4em] rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8A8A8A] mb-1">{t.auth.newPassword}</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold"
                >
                  {loading ? t.common.loading : t.auth.resetPassword}
                </button>
              </form>
            )}
          </div>
        </div>
        </main>
      )}
    </div>
  );
}
