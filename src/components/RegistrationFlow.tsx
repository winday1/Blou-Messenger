import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LocateFixed,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { COUNTRIES, detectUserCountryIso, getCountryByIso } from '../data/countries';
import { apiFetch } from '../services/api';
import type { UserProfile, UserSettings } from '../types/blou';
import { AvatarCropper } from './AvatarCropper';
import {
  BirthDatePickerSubPage,
  type BirthSubPageMode,
  MONTHS_FR,
} from './BirthDatePickerSubPage';

const DRAFT_STORAGE_KEY = 'blou_signup_draft_v1';
const TOTAL_STEPS = 13;

interface SignupDraft {
  step: number;
  firstName: string;
  lastName: string;
  birthDay: string;
  birthMonth: string;
  birthYear: string;
  countryCode: string;
  city: string;
  username: string;
  email: string;
  avatarDataUrl: string | null;
  pendingVerificationEmail: string | null;
  otpVerifyType?: 'signup' | 'email';
  otpLength?: number;
}

interface SupabaseRuntimeConfig {
  configured: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  appUrl?: string | null;
  backendMailerAvailable?: boolean;
}

function isLocalhostOrigin(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
  } catch {
    return true;
  }
}

function getSafeAppRedirectOrigin(serverAppUrl?: string | null): string | undefined {
  if (typeof window !== 'undefined' && window.location?.origin && !isLocalhostOrigin(window.location.origin)) {
    return window.location.origin;
  }
  if (serverAppUrl && !isLocalhostOrigin(serverAppUrl)) {
    return serverAppUrl;
  }
  return undefined;
}

function mapSupabaseSignupError(err: { message?: string; code?: string; status?: number }): string {
  const msg = String(err.message || '').toLowerCase();
  const code = String(err.code || '').toLowerCase();
  if (msg.includes('error sending') || msg.includes('sending confirmation') || code === 'unexpected_failure') {
    return 'Le serveur SMTP configuré dans Supabase a refusé l’envoi (erreur 500). Vérifie les identifiants/port/expéditeur SMTP dans Supabase Dashboard → Auth Logs, ou ajoute RESEND_API_KEY / SMTP dans les Secrets de BLOU.';
  }
  if (msg.includes('already registered') || msg.includes('already exists') || code === 'user_already_exists') {
    return 'Un compte BLOU existe déjà avec cette adresse email.';
  }
  if (err.status === 429 || code.includes('rate_limit') || msg.includes('rate limit') || msg.includes('security purposes')) {
    return 'Trop de demandes d’inscription ou d’envoi. Patiente quelques instants avant de réessayer.';
  }
  if (msg.includes('invalid email')) {
    return 'Adresse email invalide.';
  }
  if (msg.includes('password')) {
    return 'Le mot de passe ne respecte pas les exigences de sécurité.';
  }
  return err.message || 'Erreur lors de la création du compte Supabase Auth.';
}

function mapSupabaseOtpError(err: { message?: string; code?: string; status?: number }): string {
  const msg = String(err.message || '').toLowerCase();
  const code = String(err.code || '').toLowerCase();

  if (msg.includes('error sending') || msg.includes('sending confirmation') || code === 'unexpected_failure') {
    return 'Le serveur SMTP configuré dans Supabase a refusé l’envoi (erreur 500). Vérifie les identifiants/port/expéditeur SMTP dans Supabase Dashboard → Auth Logs, ou ajoute RESEND_API_KEY / SMTP dans les Secrets de BLOU.';
  }
  if (msg.includes('already confirmed') || msg.includes('already been used') || code === 'email_exists') {
    return 'Ce code a déjà été utilisé ou cette adresse email est déjà vérifiée.';
  }
  if (err.status === 429 || code.includes('rate_limit') || msg.includes('rate limit') || msg.includes('too many')) {
    return 'Trop de tentatives de vérification. Patiente un instant avant de réessayer.';
  }
  if (msg.includes('expired') && !msg.includes('invalid')) {
    return 'Ce code à 6 chiffres a expiré. Clique sur « Renvoyer un code par email » pour en recevoir un nouveau.';
  }
  if (code === 'otp_expired' || msg.includes('invalid') || msg.includes('expired') || msg.includes('token')) {
    return 'Code incorrect ou expiré. Vérifie les 6 chiffres saisis ou demande un nouveau code.';
  }
  return err.message || 'Impossible de vérifier ce code pour le moment.';
}

function normalizeText(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function validateBirthDate(dayStr: string, monthStr: string, yearStr: string): {
  valid: boolean;
  iso: string;
  error?: string;
} {
  const day = Number(dayStr);
  const month = Number(monthStr);
  const year = Number(yearStr);
  if (!day || !month || !year) {
    return { valid: false, iso: '' };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { valid: false, iso: '', error: 'Cette date n’existe pas dans le calendrier.' };
  }
  const now = new Date();
  if (date.getTime() > now.getTime()) {
    return { valid: false, iso: '', error: 'La date de naissance ne peut pas être dans le futur.' };
  }
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 13) {
    return {
      valid: false,
      iso: '',
      error: 'Vous devez avoir au moins 13 ans pour créer un compte BLOU.',
    };
  }
  if (age > 120) {
    return { valid: false, iso: '', error: 'Veuillez vérifier votre année de naissance.' };
  }
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { valid: true, iso };
}

export interface PasswordCriteria {
  minLength: boolean;
  uppercase: boolean;
  lowercase: boolean;
  number: boolean;
  special: boolean;
  allValid: boolean;
}

export function evaluatePasswordCriteria(pw: string): PasswordCriteria {
  const minLength = pw.length >= 8;
  const uppercase = /[A-Z]/.test(pw);
  const lowercase = /[a-z]/.test(pw);
  const number = /[0-9]/.test(pw);
  const special = /[@#$%&!*?_\-]/.test(pw);
  return {
    minLength,
    uppercase,
    lowercase,
    number,
    special,
    allValid: minLength && uppercase && lowercase && number && special,
  };
}

export function clearSignupDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasSavedSignupDraft(): boolean {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<SignupDraft>;
    return typeof parsed.step === 'number' && parsed.step >= 2 && parsed.step < 13;
  } catch {
    return false;
  }
}

interface RegistrationFlowProps {
  onBackToLogin?: () => void;
}

export function RegistrationFlow({ onBackToLogin }: RegistrationFlowProps) {
  const { completeLogin } = useBlou();

  const initialDraft = useMemo<Partial<SignupDraft>>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Partial<SignupDraft>;
      if (typeof parsed.step === 'number' && parsed.step >= 1 && parsed.step <= 12) {
        return parsed;
      }
    } catch {
      // ignore corrupted draft
    }
    return {};
  }, []);

  const [step, setStep] = useState<number>(() => {
    if (initialDraft.step && initialDraft.step >= 2 && initialDraft.step <= 12) {
      return initialDraft.step;
    }
    return 1;
  });

  // Form states (passwords are NEVER persisted to localStorage)
  const [firstName, setFirstName] = useState(initialDraft.firstName || '');
  const [lastName, setLastName] = useState(initialDraft.lastName || '');
  const [birthDay, setBirthDay] = useState(initialDraft.birthDay || '');
  const [birthMonth, setBirthMonth] = useState(initialDraft.birthMonth || '');
  const [birthYear, setBirthYear] = useState(initialDraft.birthYear || '');
  const [birthSubPage, setBirthSubPage] = useState<BirthSubPageMode | null>(null);
  const [countryCode, setCountryCode] = useState(initialDraft.countryCode || detectUserCountryIso());
  const [countrySearch, setCountrySearch] = useState('');
  const [city, setCity] = useState(initialDraft.city || '');
  const [username, setUsername] = useState(initialDraft.username || '');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(initialDraft.avatarDataUrl || null);
  const [email, setEmail] = useState(initialDraft.email || '');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(
    initialDraft.pendingVerificationEmail || null
  );
  const [otpVerifyType, setOtpVerifyType] = useState<'signup' | 'email'>(
    initialDraft.otpVerifyType === 'email' ? 'email' : 'signup'
  );
  const [otpLength, setOtpLength] = useState<number>(() => {
    const saved = Number(initialDraft.otpLength);
    return Number.isInteger(saved) && saved >= 6 && saved <= 10 ? saved : 6;
  });

  // Ephemeral security states (never saved)
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(() => {
    const saved = Number(initialDraft.otpLength);
    const len = Number.isInteger(saved) && saved >= 6 && saved <= 10 ? saved : 6;
    return Array.from({ length: len }, () => '');
  });
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Supabase client & status
  const [sbConfig, setSbConfig] = useState<SupabaseRuntimeConfig>({
    configured: false,
    supabaseUrl: null,
    supabaseAnonKey: null,
  });
  const [sbConfigLoaded, setSbConfigLoaded] = useState(false);
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const [verifiedAccessToken, setVerifiedAccessToken] = useState<string | null>(null);

  // Step-level async / validation state
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Real-time username availability state
  const [usernameStatus, setUsernameStatus] = useState<{
    checkedValue: string;
    checking: boolean;
    available: boolean;
    message?: string;
  }>({ checkedValue: '', checking: false, available: false });

  // Email resend cooldown
  const [resendCooldown, setResendCooldown] = useState(0);

  // Step 12 finalization state
  const finalizingRef = useRef(false);
  const blockAutoStepRef = useRef<number | null>(null);
  const lastAutoEmailRef = useRef<string | null>(null);
  const lastAutoPasswordKeyRef = useRef<string | null>(null);
  const lastAutoOtpRef = useRef<string | null>(null);
  const [usernameConflictInStep12, setUsernameConflictInStep12] = useState(false);
  const [finalAuth, setFinalAuth] = useState<{
    token: string;
    user: UserProfile;
    settings: UserSettings;
  } | null>(null);
  const [idCopied, setIdCopied] = useState(false);

  useEffect(() => {
    apiFetch<SupabaseRuntimeConfig>('/api/auth/supabase-config')
      .then((cfg) => {
        setSbConfig(cfg);
        if (cfg.configured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
          supabaseRef.current = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        }
      })
      .catch(() => {})
      .finally(() => setSbConfigLoaded(true));
  }, []);

  // Persist non-sensitive progress for steps 1..12
  useEffect(() => {
    if (step >= 13) return;
    try {
      const draft: SignupDraft = {
        step,
        firstName,
        lastName,
        birthDay,
        birthMonth,
        birthYear,
        countryCode,
        city,
        username,
        email,
        avatarDataUrl,
        pendingVerificationEmail,
        otpVerifyType,
        otpLength,
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore quota errors if avatar is too large; save without avatar
      try {
        const lightDraft: SignupDraft = {
          step,
          firstName,
          lastName,
          birthDay,
          birthMonth,
          birthYear,
          countryCode,
          city,
          username,
          email,
          avatarDataUrl: null,
          pendingVerificationEmail,
          otpVerifyType,
          otpLength,
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(lightDraft));
      } catch {
        // ignore
      }
    }
  }, [
    step,
    firstName,
    lastName,
    birthDay,
    birthMonth,
    birthYear,
    countryCode,
    city,
    username,
    email,
    avatarDataUrl,
    pendingVerificationEmail,
    otpVerifyType,
    otpLength,
  ]);

  // Cooldown timer for OTP resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Clear OTP input when entering Step 11 so no stale digits remain
  useEffect(() => {
    if (step === 11) {
      otpRefs.current[0]?.focus();
    }
  }, [step]);

  // Real-time debounced username availability check on Step 7 (and Step 12 conflict recovery)
  useEffect(() => {
    if (step !== 7 && !(step === 12 && usernameConflictInStep12)) return;

    const clean = username.trim().replace(/^@+/, '');
    if (!clean) {
      setUsernameStatus({ checkedValue: '', checking: false, available: false });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean)) {
      setUsernameStatus({
        checkedValue: clean,
        checking: false,
        available: false,
        message: 'Utilisez 3 à 30 caractères : lettres, chiffres et underscore (_).',
      });
      return;
    }

    let cancelled = false;
    setUsernameStatus({ checkedValue: clean, checking: true, available: false });

    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch<{ valid: boolean; available: boolean; error?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        if (cancelled) return;
        setUsernameStatus({
          checkedValue: clean,
          checking: false,
          available: res.valid && res.available,
          message: res.available ? 'Cet identifiant est disponible' : res.error || 'Cet identifiant BLOU est déjà utilisé.',
        });
      } catch {
        if (cancelled) return;
        setUsernameStatus({
          checkedValue: clean,
          checking: false,
          available: false,
          message: 'Erreur réseau lors de la vérification.',
        });
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, step, usernameConflictInStep12]);

  const birthValidation = useMemo(
    () => validateBirthDate(birthDay, birthMonth, birthYear),
    [birthDay, birthMonth, birthYear]
  );

  const passwordCriteria = useMemo(() => evaluatePasswordCriteria(password), [password]);

  const filteredCountries = useMemo(() => {
    const q = normalizeText(countrySearch);
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((c) => {
      return (
        normalizeText(c.name).includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.dialCode.toLowerCase().includes(q)
      );
    });
  }, [countrySearch]);

  const selectedCountry = useMemo(() => getCountryByIso(countryCode), [countryCode]);

  const selectedMonthLabel = useMemo(
    () => MONTHS_FR.find((m) => String(m.value) === birthMonth)?.label || '',
    [birthMonth]
  );

  const otpCode = otpDigits.join('');

  // Step 12 automatic finalization
  const runFinalization = useCallback(async () => {
    if (finalizingRef.current) return;
    finalizingRef.current = true;
    setError(null);
    setUsernameConflictInStep12(false);

    try {
      const cleanUsername = username.trim().replace(/^@+/, '');
      const checkRes = await apiFetch<{ valid: boolean; available: boolean; error?: string }>(
        `/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`
      );
      if (!checkRes.valid || !checkRes.available) {
        setUsernameConflictInStep12(true);
        setError(checkRes.error || 'Cet identifiant vient d’être pris. Choisis-en un autre.');
        finalizingRef.current = false;
        return;
      }

      const targetEmail = (pendingVerificationEmail || email).trim().toLowerCase();
      let accessToken = verifiedAccessToken;
      if (!accessToken && supabaseRef.current) {
        const { data } = await supabaseRef.current.auth.getSession();
        const session = data.session;
        const sameUserEmail = session?.user?.email?.toLowerCase() === targetEmail;
        const isConfirmed = Boolean(session?.user?.email_confirmed_at || session?.user?.confirmed_at);
        if (session?.access_token && sameUserEmail && isConfirmed) {
          accessToken = session.access_token;
        }
      }
      if (!accessToken) {
        setError('La session de vérification email a expiré. Saisis un code OTP à 6 chiffres pour confirmer ton compte.');
        setStep(11);
        finalizingRef.current = false;
        return;
      }

      const res = await apiFetch<{ token: string; user: UserProfile; settings: UserSettings }>(
        '/api/auth/supabase-complete-signup',
        {
          method: 'POST',
          body: JSON.stringify({
            accessToken,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            birthDate: birthValidation.iso,
            countryCode,
            city: city.trim(),
            username: cleanUsername,
            avatarDataUrl,
            deviceName: navigator.userAgent.slice(0, 60),
            platform: navigator.platform || 'Web',
          }),
        }
      );

      clearSignupDraft();
      setFinalAuth(res);
      window.setTimeout(() => {
        setStep(13);
      }, 650);
    } catch (err: any) {
      if (err.status === 409 && String(err.message || '').toLowerCase().includes('identifiant')) {
        setUsernameConflictInStep12(true);
      }
      setError(err.message || 'Erreur réseau pendant la préparation de ton compte.');
    } finally {
      finalizingRef.current = false;
    }
  }, [
    username,
    verifiedAccessToken,
    pendingVerificationEmail,
    email,
    firstName,
    lastName,
    birthValidation.iso,
    countryCode,
    city,
    avatarDataUrl,
  ]);

  useEffect(() => {
    if (step === 12 && !usernameConflictInStep12 && !finalAuth) {
      runFinalization();
    }
  }, [step, usernameConflictInStep12, finalAuth, runFinalization]);

  const canProceed = useMemo(() => {
    if (submitting) return false;
    switch (step) {
      case 1:
        return true;
      case 2:
        return firstName.trim().length >= 2;
      case 3:
        return lastName.trim().length >= 2;
      case 4:
        return birthValidation.valid;
      case 5:
        return Boolean(countryCode);
      case 6:
        return true; // Ville is optional
      case 7: {
        const clean = username.trim().replace(/^@+/, '');
        return (
          /^[a-zA-Z0-9_]{3,30}$/.test(clean) &&
          !usernameStatus.checking &&
          usernameStatus.available &&
          usernameStatus.checkedValue === clean
        );
      }
      case 8:
        return true; // Photo optional
      case 9:
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
      case 10:
        return passwordCriteria.allValid && Boolean(confirmPassword) && password === confirmPassword;
      case 11:
        return otpCode.length === otpLength && /^\d+$/.test(otpCode);
      case 12:
        return usernameConflictInStep12 && usernameStatus.available && !usernameStatus.checking;
      case 13:
        return Boolean(finalAuth);
      default:
        return false;
    }
  }, [
    submitting,
    step,
    firstName,
    lastName,
    birthValidation.valid,
    countryCode,
    username,
    usernameStatus,
    email,
    password,
    passwordCriteria.allValid,
    confirmPassword,
    otpCode,
    usernameConflictInStep12,
    finalAuth,
  ]);

  const handleNext = async () => {
    if (submitting) return;
    setError(null);
    setNotice(null);

    if (step === 1) {
      setStep(2);
      return;
    }

    if (step === 2) {
      if (firstName.trim().length < 2) {
        setError('Saisis un prénom valide (au moins 2 caractères).');
        return;
      }
      setStep(3);
      return;
    }

    if (step === 3) {
      if (lastName.trim().length < 2) {
        setError('Saisis un nom de famille valide (au moins 2 caractères).');
        return;
      }
      setStep(4);
      return;
    }

    if (step === 4) {
      if (!birthValidation.valid) {
        setError(birthValidation.error || 'Sélectionne une date de naissance valide.');
        return;
      }
      setBirthSubPage(null);
      setStep(5);
      return;
    }

    if (step === 5) {
      if (!countryCode) {
        setError('Sélectionne ton pays de résidence.');
        return;
      }
      setStep(6);
      return;
    }

    if (step === 6) {
      setStep(7);
      return;
    }

    if (step === 7) {
      const clean = username.trim().replace(/^@+/, '');
      if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean)) {
        setError('Utilise 3 à 30 caractères : lettres, chiffres et underscore (_).');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch<{ valid: boolean; available: boolean; error?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`
        );
        if (!res.valid || !res.available) {
          setError(res.error || 'Cet identifiant BLOU est déjà pris.');
          return;
        }
        setUsername(clean);
        setStep(8);
      } catch (err: any) {
        setError(err.message || 'Impossible de vérifier cet identifiant.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 8) {
      setStep(9);
      return;
    }

    if (step === 9) {
      const cleanEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('Saisis une adresse email valide.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch<{ valid: boolean; available: boolean; error?: string }>(
          `/api/auth/check-email?email=${encodeURIComponent(cleanEmail)}`
        );
        if (!res.valid || !res.available) {
          setError(res.error || 'Cette adresse email est déjà utilisée.');
          return;
        }
        setEmail(cleanEmail);
        setStep(10);
      } catch (err: any) {
        setError(err.message || 'Impossible de vérifier cette adresse email.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 10) {
      if (!passwordCriteria.minLength) {
        setError('Le mot de passe doit contenir au moins 8 caractères.');
        return;
      }
      if (!passwordCriteria.uppercase) {
        setError('Le mot de passe doit contenir au moins une lettre majuscule (A-Z).');
        return;
      }
      if (!passwordCriteria.lowercase) {
        setError('Le mot de passe doit contenir au moins une lettre minuscule (a-z).');
        return;
      }
      if (!passwordCriteria.number) {
        setError('Le mot de passe doit contenir au moins un chiffre (0-9).');
        return;
      }
      if (!passwordCriteria.special) {
        setError('Le mot de passe doit obligatoirement contenir au moins un symbole spécial parmi : @ # $ % & ! * ? _ -');
        return;
      }
      if (!confirmPassword) {
        setError('Veuillez confirmer votre mot de passe.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Les deux mots de passe ne correspondent pas.');
        return;
      }
      if (!sbConfig.configured || !supabaseRef.current) {
        setError(
          'Supabase Auth n’est pas encore configuré dans cet environnement. Configure VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY pour envoyer le code de vérification par email.'
        );
        return;
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanUsername = username.trim().replace(/^@+/, '');
      const safeOrigin = getSafeAppRedirectOrigin(sbConfig.appUrl);

      setSubmitting(true);
      try {
        if (sbConfig.backendMailerAvailable) {
          const otpRes = await apiFetch<{ ok: boolean; otpType?: 'signup' | 'email'; otpLength?: number }>(
            '/api/auth/supabase-signup-otp',
            {
              method: 'POST',
              body: JSON.stringify({
                email: cleanEmail,
                password,
                firstName: firstName.trim(),
                lastName: lastName.trim(),
                birthDate: birthValidation.iso,
                countryCode,
                city: city.trim(),
                username: cleanUsername,
              }),
            }
          );

          const nextLen =
            typeof otpRes.otpLength === 'number' && otpRes.otpLength >= 6 && otpRes.otpLength <= 10
              ? otpRes.otpLength
              : 6;
          setPassword('');
          setConfirmPassword('');
          setOtpLength(nextLen);
          setOtpDigits(Array.from({ length: nextLen }, () => ''));
          setPendingVerificationEmail(cleanEmail);
          setOtpVerifyType(otpRes.otpType === 'email' ? 'email' : 'signup');
          setResendCooldown(60);
          setStep(11);
          return;
        }

        const { data, error: signUpErr } = await supabaseRef.current.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            ...(safeOrigin ? { emailRedirectTo: safeOrigin } : {}),
            data: {
              first_name: firstName.trim(),
              last_name: lastName.trim(),
              username: cleanUsername,
              birth_date: birthValidation.iso,
              country_code: countryCode,
              city: city.trim(),
            },
          },
        });

        if (signUpErr) {
          setError(mapSupabaseSignupError(signUpErr));
          return;
        }

        // Supabase returns empty identities when an existing verified email tries to re-register
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setError('Un compte BLOU existe déjà avec cette adresse email.');
          return;
        }

        // Clear plaintext passwords from memory immediately
        setPassword('');
        setConfirmPassword('');
        setOtpDigits(['', '', '', '', '', '']);
        setPendingVerificationEmail(cleanEmail);
        setOtpVerifyType('signup');

        if (data.session?.access_token && (data.user?.email_confirmed_at || data.user?.confirmed_at)) {
          setVerifiedAccessToken(data.session.access_token);
          setStep(12);
        } else {
          setResendCooldown(60);
          setStep(11);
        }
      } catch (err: any) {
        setError(mapSupabaseSignupError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 11) {
      if (otpCode.length !== otpLength || !/^\d+$/.test(otpCode)) {
        setError(`Saisis le code de vérification complet à ${otpLength} chiffres.`);
        return;
      }
      if (!supabaseRef.current) {
        setError('Client Supabase Auth indisponible.');
        return;
      }

      const targetEmail = (pendingVerificationEmail || email).trim().toLowerCase();
      setSubmitting(true);
      try {
        const { data, error: verifyErr } = await supabaseRef.current.auth.verifyOtp({
          email: targetEmail,
          token: otpCode,
          type: otpVerifyType,
        });

        if (verifyErr) {
          setError(mapSupabaseOtpError(verifyErr));
          return;
        }

        const accessToken = data.session?.access_token || null;
        const emailMatches = !data.user?.email || data.user.email.toLowerCase() === targetEmail;
        const confirmed = Boolean(data.user?.email_confirmed_at || data.user?.confirmed_at);
        if (!accessToken || !confirmed || !emailMatches) {
          setError('La confirmation email n’a pas encore été validée par Supabase Auth.');
          return;
        }

        setVerifiedAccessToken(accessToken);
        setStep(12);
      } catch (err: any) {
        setError(mapSupabaseOtpError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (step === 12 && usernameConflictInStep12) {
      setUsernameConflictInStep12(false);
      runFinalization();
      return;
    }

    if (step === 13 && finalAuth) {
      completeLogin(finalAuth.token, finalAuth.user, finalAuth.settings);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || submitting || !supabaseRef.current) return;
    setError(null);
    setNotice(null);
    const targetEmail = (pendingVerificationEmail || email).trim().toLowerCase();
    const safeOrigin = getSafeAppRedirectOrigin(sbConfig.appUrl);
    setSubmitting(true);
    try {
      if (sbConfig.backendMailerAvailable) {
        const resendRes = await apiFetch<{ ok: boolean; otpType?: 'signup' | 'email'; otpLength?: number }>(
          '/api/auth/supabase-resend-otp',
          {
            method: 'POST',
            body: JSON.stringify({
              email: targetEmail,
              firstName: firstName.trim(),
            }),
          }
        );
        const nextLen =
          typeof resendRes.otpLength === 'number' && resendRes.otpLength >= 6 && resendRes.otpLength <= 10
            ? resendRes.otpLength
            : otpLength;
        setOtpLength(nextLen);
        setOtpDigits(Array.from({ length: nextLen }, () => ''));
        setOtpVerifyType(resendRes.otpType === 'signup' ? 'signup' : 'email');
        setNotice(`Un nouveau code à ${nextLen} chiffres vient d’être envoyé par email.`);
      } else {
        const { error: resendErr } = await supabaseRef.current.auth.resend({
          type: 'signup',
          email: targetEmail,
          ...(safeOrigin ? { options: { emailRedirectTo: safeOrigin } } : {}),
        });
        if (resendErr) {
          setError(mapSupabaseOtpError(resendErr));
          return;
        }
        setOtpLength(6);
        setOtpDigits(Array.from({ length: 6 }, () => ''));
        setOtpVerifyType('signup');
        setNotice('Un nouveau code à 6 chiffres vient d’être envoyé par email.');
      }
      setResendCooldown(60);
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (err: any) {
      setError(mapSupabaseOtpError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;

  // Auto-advance smoothly when fields on the current step are validly completed
  useEffect(() => {
    if (submitting || error) return;
    if (blockAutoStepRef.current === step) return;

    if (step === 1) {
      const t = window.setTimeout(() => setStep(2), 1400);
      return () => clearTimeout(t);
    }

    if (step === 2 && firstName.trim().length >= 2) {
      const t = window.setTimeout(() => handleNextRef.current(), 1100);
      return () => clearTimeout(t);
    }

    if (step === 3 && lastName.trim().length >= 2) {
      const t = window.setTimeout(() => handleNextRef.current(), 1100);
      return () => clearTimeout(t);
    }

    if (step === 4 && birthSubPage === null && birthValidation.valid) {
      const t = window.setTimeout(() => handleNextRef.current(), 500);
      return () => clearTimeout(t);
    }

    if (step === 6 && city.trim().length >= 2) {
      const t = window.setTimeout(() => handleNextRef.current(), 1100);
      return () => clearTimeout(t);
    }

    if (step === 7) {
      const clean = username.trim().replace(/^@+/, '');
      if (
        /^[a-zA-Z0-9_]{3,30}$/.test(clean) &&
        !usernameStatus.checking &&
        usernameStatus.available &&
        usernameStatus.checkedValue === clean
      ) {
        const t = window.setTimeout(() => handleNextRef.current(), 550);
        return () => clearTimeout(t);
      }
    }

    if (step === 9) {
      const cleanEmail = email.trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(cleanEmail) && lastAutoEmailRef.current !== cleanEmail) {
        const t = window.setTimeout(() => {
          lastAutoEmailRef.current = cleanEmail;
          handleNextRef.current();
        }, 950);
        return () => clearTimeout(t);
      }
    }

    if (step === 10 && sbConfig.configured) {
      const pwKey = `${email.trim().toLowerCase()}::${password}::${confirmPassword}`;
      if (passwordCriteria.allValid && Boolean(confirmPassword) && password === confirmPassword && lastAutoPasswordKeyRef.current !== pwKey) {
        const t = window.setTimeout(() => {
          lastAutoPasswordKeyRef.current = pwKey;
          handleNextRef.current();
        }, 750);
        return () => clearTimeout(t);
      }
    }

    if (step === 11) {
      if (otpCode.length === otpLength && /^\d+$/.test(otpCode) && lastAutoOtpRef.current !== otpCode) {
        const t = window.setTimeout(() => {
          lastAutoOtpRef.current = otpCode;
          handleNextRef.current();
        }, 180);
        return () => clearTimeout(t);
      }
    }

    if (step === 12 && usernameConflictInStep12) {
      const clean = username.trim().replace(/^@+/, '');
      if (
        /^[a-zA-Z0-9_]{3,30}$/.test(clean) &&
        !usernameStatus.checking &&
        usernameStatus.available &&
        usernameStatus.checkedValue === clean
      ) {
        const t = window.setTimeout(() => {
          setUsernameConflictInStep12(false);
          runFinalization();
        }, 550);
        return () => clearTimeout(t);
      }
    }

    if (step === 13 && finalAuth) {
      const t = window.setTimeout(() => {
        completeLogin(finalAuth.token, finalAuth.user, finalAuth.settings);
      }, 1200);
      return () => clearTimeout(t);
    }
  }, [
    step,
    submitting,
    error,
    firstName,
    lastName,
    birthSubPage,
    birthValidation.valid,
    city,
    username,
    usernameStatus,
    email,
    password,
    confirmPassword,
    sbConfig.configured,
    otpCode,
    otpLength,
    usernameConflictInStep12,
    finalAuth,
    runFinalization,
    completeLogin,
  ]);

  const handleBack = () => {
    if (submitting) return;
    setError(null);
    setNotice(null);

    if (step === 4 && birthSubPage !== null) {
      setBirthSubPage(null);
      return;
    }

    if (step === 1) {
      if (onBackToLogin) {
        clearSignupDraft();
        onBackToLogin();
      }
      return;
    }

    if (step === 12) {
      finalizingRef.current = false;
      setUsernameConflictInStep12(false);
      blockAutoStepRef.current = 11;
      setStep(11);
      return;
    }

    if (step === 11) {
      setOtpDigits(Array.from({ length: otpLength }, () => ''));
      setOtpVerifyType('signup');
      lastAutoOtpRef.current = null;
      lastAutoPasswordKeyRef.current = null;
      blockAutoStepRef.current = 10;
      setStep(10);
      return;
    }

    if (step > 1 && step < 13) {
      const target = Math.max(1, step - 1);
      blockAutoStepRef.current = target;
      if (target === 9) lastAutoEmailRef.current = null;
      if (target === 10) lastAutoPasswordKeyRef.current = null;
      setStep(target);
    }
  };

  const handleOtpInputChange = (index: number, raw: string) => {
    blockAutoStepRef.current = null;
    lastAutoOtpRef.current = null;
    setError(null);
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, otpLength).split('');
      const next = Array.from({ length: otpLength }, () => '');
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(chars.length, otpLength - 1);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[index] = cleaned;
    setOtpDigits(next);
    if (index < otpLength - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!otpDigits[index] && index > 0) {
        otpRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < otpLength - 1) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, otpLength);
    if (!pasted) return;
    e.preventDefault();
    blockAutoStepRef.current = null;
    lastAutoOtpRef.current = null;
    setError(null);
    const next = Array.from({ length: otpLength }, () => '');
    pasted.split('').forEach((ch, idx) => {
      next[idx] = ch;
    });
    setOtpDigits(next);
    const focusIdx = Math.min(pasted.length - 1, otpLength - 1);
    otpRefs.current[Math.max(0, focusIdx)]?.focus();
  };

  const progressPercent = (step / TOTAL_STEPS) * 100;

  return (
    <div className="h-dvh w-full flex flex-col bg-white dark:bg-[#080808] text-[#080808] dark:text-white overflow-hidden">
      {/* Discrete Top Bar + Icon-only Back Arrow + Step Number + Thin Progress Bar */}
      <header className="shrink-0 pt-safe bg-white dark:bg-[#080808]">
        <div className="h-14 px-4 flex items-center justify-between max-w-2xl mx-auto w-full">
          <div className="w-12 flex items-center justify-start">
            {((step === 1 && Boolean(onBackToLogin)) || (step > 1 && step < 13)) && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Retour"
                className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <img
              src="/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg"
              alt="BLOU"
              className="w-6 h-6 rounded-md object-cover border border-[#EAEAEA] dark:border-[#242424]"
            />
            <span className="font-billabong text-2xl leading-none text-[#080808] dark:text-white select-none">
              BLOU
            </span>
          </div>

          <div className="w-12 flex items-center justify-end">
            <span className="text-xs font-mono-tabular text-[#8A8A8A]">
              {String(step).padStart(2, '0')} / {TOTAL_STEPS}
            </span>
          </div>
        </div>

        <div className="w-full h-[2px] bg-[#EAEAEA] dark:bg-[#202020] overflow-hidden">
          <motion.div
            className="h-full bg-[#080808] dark:bg-white"
            initial={false}
            animate={{ width: `${progressPercent}%` }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          />
        </div>
      </header>

      {step === 4 && birthSubPage !== null ? (
        <BirthDatePickerSubPage
          mode={birthSubPage}
          selectedDay={birthDay}
          selectedMonth={birthMonth}
          selectedYear={birthYear}
          onSelectDay={(d) => {
            setError(null);
            blockAutoStepRef.current = null;
            setBirthDay(d);
            setBirthSubPage(null);
          }}
          onSelectMonth={(m) => {
            setError(null);
            blockAutoStepRef.current = null;
            setBirthMonth(m);
            setBirthSubPage(null);
          }}
          onSelectYear={(y) => {
            setError(null);
            blockAutoStepRef.current = null;
            setBirthYear(y);
            setBirthSubPage(null);
          }}
          onClose={() => setBirthSubPage(null)}
        />
      ) : (
        /* Scrollable Centered Step Viewport */
        <main className="flex-1 min-h-0 overflow-y-auto px-5 py-6 flex flex-col justify-center">
        <div className="w-full max-w-md mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="space-y-6"
            >
              {/* STEP 1 — BIENVENUE */}
              {step === 1 && (
                <div
                  onClick={() => {
                    blockAutoStepRef.current = null;
                    setStep(2);
                  }}
                  className="text-center space-y-6 py-4 cursor-pointer"
                >
                  <div className="flex justify-center">
                    <img
                      src="/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg"
                      alt="Logo officiel BLOU"
                      className="w-24 h-24 rounded-3xl object-cover border border-[#EAEAEA] dark:border-[#242424]"
                    />
                  </div>
                  <div className="space-y-3">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Bienvenue dans un nouveau monde de communication.
                    </h1>
                    <p className="text-base text-[#8A8A8A]">
                      Connecte-toi avec le monde entier.
                    </p>
                  </div>
                </div>
              )}

              {/* STEP 2 — PRÉNOM */}
              {step === 2 && (
                <div className="space-y-6">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                    Comment tu t'appelles ?
                  </h1>
                  <input
                    type="text"
                    autoFocus
                    value={firstName}
                    onChange={(e) => {
                      setError(null);
                      blockAutoStepRef.current = null;
                      setFirstName(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canProceed) handleNext();
                    }}
                    placeholder="Ton prénom"
                    className="w-full px-4 py-4 text-lg rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
                  />
                </div>
              )}

              {/* STEP 3 — NOM */}
              {step === 3 && (
                <div className="space-y-6">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                    Et ton nom de famille ?
                  </h1>
                  <input
                    type="text"
                    autoFocus
                    value={lastName}
                    onChange={(e) => {
                      setError(null);
                      blockAutoStepRef.current = null;
                      setLastName(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canProceed) handleNext();
                    }}
                    placeholder="Ton nom de famille"
                    className="w-full px-4 py-4 text-lg rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
                  />
                </div>
              )}

              {/* STEP 4 — DATE DE NAISSANCE */}
              {step === 4 && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Quelle est ta date de naissance ?
                    </h1>
                    <p className="text-sm text-[#8A8A8A]">
                      Sélectionne le jour, le mois et l’année.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setBirthSubPage('day')}
                      className="w-full min-h-[60px] px-4 py-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white flex items-center justify-between text-left transition-colors"
                    >
                      <div>
                        <span className="block text-[11px] uppercase tracking-wider text-[#8A8A8A]">
                          Jour
                        </span>
                        <span className="text-lg font-semibold font-mono-tabular">
                          {birthDay ? birthDay.padStart(2, '0') : 'Choisir le jour'}
                        </span>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[#8A8A8A] shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setBirthSubPage('month')}
                      className="w-full min-h-[60px] px-4 py-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white flex items-center justify-between text-left transition-colors"
                    >
                      <div>
                        <span className="block text-[11px] uppercase tracking-wider text-[#8A8A8A]">
                          Mois
                        </span>
                        <span className="text-lg font-semibold">
                          {selectedMonthLabel || 'Choisir le mois'}
                        </span>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[#8A8A8A] shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setBirthSubPage('year')}
                      className="w-full min-h-[60px] px-4 py-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white flex items-center justify-between text-left transition-colors"
                    >
                      <div>
                        <span className="block text-[11px] uppercase tracking-wider text-[#8A8A8A]">
                          Année
                        </span>
                        <span className="text-lg font-semibold font-mono-tabular">
                          {birthYear || 'Choisir l’année'}
                        </span>
                      </div>
                      <ChevronRight className="w-5 h-5 text-[#8A8A8A] shrink-0" />
                    </button>
                  </div>

                  {birthDay && birthMonth && birthYear && (
                    birthValidation.valid ? (
                      <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {birthDay.padStart(2, '0')} {selectedMonthLabel} {birthYear}
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        {birthValidation.error}
                      </p>
                    )
                  )}
                </div>
              )}

              {/* STEP 5 — PAYS */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Dans quel pays vis-tu ?
                    </h1>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={countrySearch}
                        onChange={(e) => setCountrySearch(e.target.value)}
                        placeholder="Rechercher un pays..."
                        className="w-full min-h-[44px] pl-10 pr-9 py-2.5 text-sm rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                      />
                      {countrySearch && (
                        <button
                          type="button"
                          onClick={() => setCountrySearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8A8A] p-1"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        blockAutoStepRef.current = null;
                        setCountryCode(detectUserCountryIso());
                        window.setTimeout(() => setStep(6), 220);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#141414] shrink-0 transition-colors"
                    >
                      <LocateFixed className="w-3.5 h-3.5" />
                      <span>Auto</span>
                    </button>
                  </div>

                  <div className="text-xs text-[#8A8A8A] flex items-center justify-between px-1">
                    <span>
                      Sélection : {selectedCountry.flag} {selectedCountry.name}
                    </span>
                    <span className="font-mono-tabular">{filteredCountries.length}</span>
                  </div>

                  <div className="max-h-[260px] overflow-y-auto rounded-xl border border-[#EAEAEA] dark:border-[#242424] divide-y divide-[#EAEAEA] dark:divide-[#1C1C1C]">
                    {filteredCountries.length === 0 ? (
                      <p className="p-6 text-center text-xs text-[#8A8A8A]">Aucun pays trouvé.</p>
                    ) : (
                      filteredCountries.map((c) => {
                        const active = c.iso === countryCode;
                        return (
                          <button
                            key={c.iso}
                            type="button"
                            onClick={() => {
                              blockAutoStepRef.current = null;
                              setCountryCode(c.iso);
                              window.setTimeout(() => setStep(6), 220);
                            }}
                            className={`w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between text-left transition-colors ${
                              active
                                ? 'bg-[#F5F5F5] dark:bg-[#161616]'
                                : 'hover:bg-[#F5F5F5]/60 dark:hover:bg-[#121212]'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <span className="text-lg leading-none shrink-0">{c.flag}</span>
                              <span className={`text-sm truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                                {c.name}
                              </span>
                            </span>
                            <span className="flex items-center gap-2.5 shrink-0">
                              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{c.dialCode}</span>
                              {active && <Check className="w-4 h-4" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* STEP 6 — VILLE */}
              {step === 6 && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Dans quelle ville habites-tu ?
                    </h1>
                    <p className="text-sm text-[#8A8A8A]">Facultatif — tu peux aussi passer directement.</p>
                  </div>
                  <input
                    type="text"
                    autoFocus
                    value={city}
                    onChange={(e) => {
                      blockAutoStepRef.current = null;
                      setCity(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canProceed) handleNext();
                    }}
                    placeholder="Ex. Goma, Kinshasa, Paris..."
                    className="w-full px-4 py-4 text-lg rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
                  />
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        blockAutoStepRef.current = null;
                        setStep(7);
                      }}
                      className="min-h-[40px] px-4 text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white transition-colors"
                    >
                      Ignorer cette étape
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 7 — IDENTIFIANT BLOU */}
              {step === 7 && (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Choisis ton identifiant BLOU.
                    </h1>
                    <p className="text-sm text-[#8A8A8A]">
                      Exemple : <span className="font-mono-tabular text-[#080808] dark:text-white">@jeanpatrick</span>
                    </p>
                  </div>

                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-mono-tabular text-[#8A8A8A]">
                      @
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={username}
                      onChange={(e) => {
                        setError(null);
                        blockAutoStepRef.current = null;
                        setUsername(e.target.value.replace(/^@+/, '').replace(/\s+/g, ''));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && canProceed) handleNext();
                      }}
                      placeholder="jeanpatrick"
                      className="w-full pl-9 pr-10 py-4 text-lg font-mono-tabular rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
                    />
                    {usernameStatus.checking && (
                      <Loader2 className="w-4 h-4 animate-spin text-[#8A8A8A] absolute right-4 top-1/2 -translate-y-1/2" />
                    )}
                  </div>

                  <div className="min-h-[20px]">
                    {usernameStatus.checking ? (
                      <p className="text-xs text-[#8A8A8A]">Vérification en cours...</p>
                    ) : usernameStatus.available ? (
                      <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Cet identifiant est disponible</span>
                      </p>
                    ) : usernameStatus.message ? (
                      <p className="text-xs text-red-600 dark:text-red-400 inline-flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{usernameStatus.message}</span>
                      </p>
                    ) : (
                      <p className="text-xs text-[#8A8A8A]">
                        Lettres, chiffres et underscore (_) uniquement.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* STEP 8 — PHOTO DE PROFIL */}
              {step === 8 && (
                <div className="space-y-5">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight text-center">
                    Ajoute une photo de profil.
                  </h1>
                  <AvatarCropper
                    value={avatarDataUrl}
                    onChange={(cropped) => {
                      setAvatarDataUrl(cropped);
                      if (cropped) {
                        blockAutoStepRef.current = null;
                        window.setTimeout(() => setStep(9), 420);
                      }
                    }}
                    onSkip={() => {
                      blockAutoStepRef.current = null;
                      setStep(9);
                    }}
                  />
                </div>
              )}

              {/* STEP 9 — ADRESSE EMAIL */}
              {step === 9 && (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Quelle adresse email souhaites-tu utiliser ?
                    </h1>
                    <p className="text-sm text-[#8A8A8A]">
                      Un code de vérification te sera envoyé par email.
                    </p>
                  </div>
                  <input
                    type="email"
                    autoFocus
                    value={email}
                    onChange={(e) => {
                      setError(null);
                      blockAutoStepRef.current = null;
                      lastAutoEmailRef.current = null;
                      setEmail(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canProceed) handleNext();
                    }}
                    placeholder="nom@exemple.com"
                    className="w-full px-4 py-4 text-lg rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
                  />
                  {submitting && (
                    <p className="text-xs text-[#8A8A8A] inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Vérification de l’adresse email...</span>
                    </p>
                  )}
                </div>
              )}

              {/* STEP 10 — MOT DE PASSE */}
              {step === 10 && (
                <div className="space-y-5">
                  <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                    Crée ton mot de passe.
                  </h1>

                  <div className="space-y-3.5">
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoFocus
                        value={password}
                        onChange={(e) => {
                          setError(null);
                          blockAutoStepRef.current = null;
                          lastAutoPasswordKeyRef.current = null;
                          setPassword(e.target.value);
                        }}
                        placeholder="Mot de passe"
                        className="w-full pl-4 pr-11 py-3.5 text-base rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#8A8A8A]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => {
                          setError(null);
                          blockAutoStepRef.current = null;
                          lastAutoPasswordKeyRef.current = null;
                          setConfirmPassword(e.target.value);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && canProceed) handleNext();
                        }}
                        placeholder="Confirme le mot de passe"
                        className="w-full pl-4 pr-11 py-3.5 text-base rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-[#8A8A8A]"
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Strength Indicator */}
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((lvl) => {
                        const active = passwordStrength.score >= lvl;
                        const colorClass =
                          passwordStrength.score <= 1
                            ? 'bg-red-500'
                            : passwordStrength.score === 2
                            ? 'bg-amber-500'
                            : passwordStrength.score === 3
                            ? 'bg-[#080808] dark:bg-white'
                            : 'bg-emerald-600 dark:bg-emerald-400';
                        return (
                          <div
                            key={lvl}
                            className={`h-1.5 rounded-full transition-colors ${
                              active ? colorClass : 'bg-[#EAEAEA] dark:bg-[#242424]'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#8A8A8A]">
                      <span>Au moins 8 caractères, majuscule, chiffre et symbole</span>
                      {passwordStrength.label && (
                        <span className="font-semibold text-[#080808] dark:text-white">
                          {passwordStrength.label}
                        </span>
                      )}
                    </div>
                  </div>

                  {submitting && (
                    <p className="text-xs text-[#8A8A8A] inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Envoi du code de vérification...</span>
                    </p>
                  )}

                  {sbConfigLoaded && !sbConfig.configured && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      Supabase Auth requis : configure VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans les secrets pour valider l’email.
                    </p>
                  )}
                </div>
              )}

              {/* STEP 11 — VÉRIFICATION EMAIL */}
              {step === 11 && (
                <div className="space-y-6">
                  <div className="space-y-2">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Vérifions ton adresse email.
                    </h1>
                    <p className="text-sm text-[#8A8A8A]">
                      Saisis le code à {otpLength} chiffres envoyé à{' '}
                      <span className="font-medium text-[#080808] dark:text-white">
                        {pendingVerificationEmail || email}
                      </span>
                    </p>
                  </div>

                  <div
                    className={`grid ${
                      otpLength >= 8
                        ? 'grid-cols-8 gap-1.5 sm:gap-2'
                        : otpLength === 7
                        ? 'grid-cols-7 gap-1.5 sm:gap-2'
                        : 'grid-cols-6 gap-2 sm:gap-3'
                    }`}
                  >
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={otpLength}
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        value={digit}
                        onChange={(e) => handleOtpInputChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        onPaste={handleOtpPaste}
                        className={`${
                          otpLength >= 8 ? 'h-12 sm:h-14 text-lg sm:text-xl' : 'h-14 sm:h-16 text-2xl'
                        } text-center font-mono-tabular font-semibold rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors`}
                      />
                    ))}
                  </div>

                  {submitting && (
                    <p className="text-xs text-[#8A8A8A] inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Vérification du code en cours...</span>
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || submitting}
                        onClick={handleResendOtp}
                        className="font-medium text-[#080808] dark:text-white disabled:text-[#8A8A8A] underline-offset-2 hover:underline disabled:no-underline"
                      >
                        {resendCooldown > 0
                          ? `Renvoyer un code (${resendCooldown}s)`
                          : 'Renvoyer un code par email'}
                      </button>
                    </div>
                    <p className="text-xs text-[#8A8A8A]">
                      Vérifie aussi tes spams ou courriers indésirables.
                    </p>
                  </div>
                </div>
              )}

              {/* STEP 12 — PRÉPARATION DU COMPTE */}
              {step === 12 && (
                <div className="text-center space-y-6 py-6">
                  {!usernameConflictInStep12 ? (
                    <>
                      <div className="flex justify-center">
                        <div className="w-16 h-16 rounded-full border-2 border-[#EAEAEA] dark:border-[#242424] border-t-[#080808] dark:border-t-white animate-spin" />
                      </div>
                      <div className="space-y-2">
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
                          Nous préparons ton espace BLOU...
                        </h1>
                        <p className="text-sm text-[#8A8A8A]">
                          Finalisation de ton identité et sécurisation du profil.
                        </p>
                      </div>
                      {error && (
                        <button
                          type="button"
                          onClick={runFinalization}
                          className="min-h-[44px] px-5 py-2 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold"
                        >
                          Réessayer
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="text-left space-y-4">
                      <h1 className="text-2xl font-semibold tracking-tight">
                        Choisis un autre identifiant BLOU
                      </h1>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg font-mono-tabular text-[#8A8A8A]">
                          @
                        </span>
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => {
                            setError(null);
                            setUsername(e.target.value.replace(/^@+/, '').replace(/\s+/g, ''));
                          }}
                          className="w-full pl-9 pr-4 py-3.5 text-lg font-mono-tabular rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none"
                        />
                      </div>
                      {usernameStatus.available && (
                        <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          Cet identifiant est disponible
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 13 — BIENVENUE SUR BLOU */}
              {step === 13 && (
                <div
                  onClick={() => {
                    if (finalAuth) {
                      completeLogin(finalAuth.token, finalAuth.user, finalAuth.settings);
                    }
                  }}
                  className="text-center space-y-6 py-4 cursor-pointer"
                >
                  <div className="flex justify-center">
                    <div className="relative">
                      <img
                        src="/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg"
                        alt="Logo officiel BLOU"
                        className="w-24 h-24 rounded-3xl object-cover border border-[#EAEAEA] dark:border-[#242424]"
                      />
                      <span className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center border-2 border-white dark:border-[#080808]">
                        <Sparkles className="w-4 h-4" />
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
                      Félicitations, bienvenue dans l'univers blou !
                    </h1>
                    <p className="text-base text-[#8A8A8A]">
                      Le monde est désormais à portée de conversation.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="p-3.5 rounded-xl bg-[#F5F5F5] dark:bg-[#161616] border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        </main>
      )}
    </div>
  );
}
