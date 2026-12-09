import {
  Bell,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Database,
  Download,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  MapPin,
  Palette,
  QrCode,
  Shield,
  Smartphone,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { formatLocalDate, getCountryByIso } from '../data/countries';
import { LANGUAGE_LABELS } from '../i18n/translations';
import { apiFetch, uploadMediaFile } from '../services/api';
import type { PrivacyAudience, UserDevice, UserProfile } from '../types/blou';
import { Avatar } from './Avatar';
import { BiometricBlouIdSubPage } from './BiometricBlouIdSubPage';
import { CountryPickerPage } from './CountryPickerPage';
import { LanguagePickerPage } from './LanguagePickerPage';
import { OptionPickerPage } from './OptionPickerPage';

type SettingsTab =
  | 'overview'
  | 'account'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'storage'
  | 'help'
  | 'about';

type PrivacySettingKey =
  | 'privacyPhoto'
  | 'privacyOnline'
  | 'privacyLastSeen'
  | 'privacyGroupAdd'
  | 'privacyContactMe';

type ProfileSubPage =
  | { type: 'none' }
  | { type: 'country-settings' }
  | { type: 'country-edit' }
  | { type: 'language' }
  | { type: 'video-quality' }
  | { type: 'biometric-blou-id' }
  | { type: 'privacy'; key: PrivacySettingKey; label: string };

export function ProfileSection() {
  const {
    user,
    settings,
    t,
    theme,
    language,
    updateTheme,
    updateLanguage,
    refreshProfile,
    refreshSettings,
    refreshConversations,
    setSelectedBlouIdUsername,
    logout,
  } = useBlou();

  const [tab, setTab] = useState<SettingsTab>('overview');
  const [subPage, setSubPage] = useState<ProfileSubPage>({ type: 'none' });
  const [editing, setEditing] = useState(false);

  // Profile form state
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [username, setUsername] = useState(user?.username || '');
  const [countryCode, setCountryCode] = useState(user?.countryCode || 'CD');
  const [city, setCity] = useState(user?.city || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [copiedBlouId, setCopiedBlouId] = useState(false);

  // Privacy / devices / blocked
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<UserProfile[]>([]);
  const [pinInput, setPinInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
      setUsername(user.username);
      setCountryCode(user.countryCode);
      setCity(user.city || '');
      setBio(user.bio || '');
      setPhone(user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    if (tab === 'privacy') {
      apiFetch<{ devices: UserDevice[] }>('/api/devices')
        .then((r) => setDevices(r.devices))
        .catch(() => {});
      apiFetch<{ blocked: UserProfile[] }>('/api/blocked')
        .then((r) => setBlockedUsers(r.blocked))
        .catch(() => {});
    }
  }, [tab]);

  if (!user || !settings) return null;

  const country = getCountryByIso(user.countryCode);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const up = await uploadMediaFile(file, 'avatar');
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          avatarUrl: up.publicUrl || up.url,
          avatarStoragePath: up.storagePath || null,
        }),
      });
      refreshProfile(res.user);
      refreshConversations().catch(() => {});
      setFeedback('Photo de profil mise à jour.');
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ firstName, lastName, username, countryCode, city, bio, phone }),
      });
      refreshProfile(res.user);
      setEditing(false);
      setFeedback('Profil enregistré.');
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    const data = await apiFetch('/api/account/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `blou-export-${user.username}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    await apiFetch('/api/account', { method: 'DELETE' });
    await logout();
  };

  const requestPushPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  const editCountry = getCountryByIso(countryCode);

  const handleSaveCountrySetting = async (nextIso: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ countryCode: nextIso }),
      });
      refreshProfile(res.user);
      setCountryCode(res.user.countryCode);
      setFeedback(t.profile.countryUpdated);
      setSubPage({ type: 'none' });
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setSaving(false);
    }
  };

  const AUDIENCE_LABELS: Record<PrivacyAudience, string> = {
    everyone: 'Tout le monde',
    contacts: 'Mes contacts',
    nobody: 'Personne',
  };

  if (subPage.type === 'country-settings') {
    return (
      <CountryPickerPage
        selectedIso={user.countryCode}
        saving={saving}
        onSelect={handleSaveCountrySetting}
        onBack={() => setSubPage({ type: 'none' })}
      />
    );
  }

  if (subPage.type === 'country-edit') {
    return (
      <CountryPickerPage
        selectedIso={countryCode}
        onSelect={(iso) => {
          setCountryCode(iso);
          setSubPage({ type: 'none' });
        }}
        onBack={() => setSubPage({ type: 'none' })}
      />
    );
  }

  if (subPage.type === 'language') {
    return (
      <LanguagePickerPage
        selectedLanguage={language}
        onSelect={async (codeChoice) => {
          await updateLanguage(codeChoice);
          setSubPage({ type: 'none' });
        }}
        onBack={() => setSubPage({ type: 'none' })}
      />
    );
  }

  if (subPage.type === 'privacy') {
    return (
      <OptionPickerPage<PrivacyAudience>
        title={subPage.label}
        subtitle={t.profile.privacy}
        selectedValue={(settings as any)[subPage.key] as PrivacyAudience}
        options={[
          { value: 'everyone', label: 'Tout le monde', description: 'Visible ou autorisé pour tous les utilisateurs BLOU.' },
          { value: 'contacts', label: 'Mes contacts', description: 'Uniquement les contacts enregistrés sur BLOU.' },
          { value: 'nobody', label: 'Personne', description: 'Strictement masqué et désactivé pour les autres.' },
        ]}
        onSelect={async (val) => {
          await refreshSettings({ [subPage.key]: val });
          setSubPage({ type: 'none' });
        }}
        onBack={() => setSubPage({ type: 'none' })}
      />
    );
  }

  if (subPage.type === 'video-quality') {
    return (
      <OptionPickerPage<'standard' | 'low'>
        title="Qualité vidéo"
        subtitle={t.profile.storageAndConnect}
        selectedValue={settings.videoQuality}
        options={[
          { value: 'standard', label: 'Standard', description: 'Qualité vidéo équilibrée pour les connexions normales.' },
          { value: 'low', label: 'Économie (bas débit)', description: 'Réduit la consommation de données mobiles et accélère l’envoi.' },
        ]}
        onSelect={async (val) => {
          await refreshSettings({ videoQuality: val });
          setSubPage({ type: 'none' });
        }}
        onBack={() => setSubPage({ type: 'none' })}
      />
    );
  }

  if (subPage.type === 'biometric-blou-id') {
    return <BiometricBlouIdSubPage onBack={() => setSubPage({ type: 'none' })} />;
  }

  const menuItems: Array<{
    id: SettingsTab | 'country' | 'language';
    label: string;
    value?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'account', label: t.profile.account, icon: UserIcon },
    { id: 'privacy', label: t.profile.privacy, icon: Shield },
    { id: 'notifications', label: t.profile.notifications, icon: Bell },
    { id: 'appearance', label: t.profile.appearance, icon: Palette },
    { id: 'country', label: t.profile.country, value: `${country.flag} ${country.name}`, icon: MapPin },
    { id: 'language', label: t.profile.language, value: LANGUAGE_LABELS[language], icon: Globe },
    { id: 'storage', label: t.profile.storageAndConnect, icon: Database },
    { id: 'help', label: t.profile.help, icon: HelpCircle },
    { id: 'about', label: t.profile.about, icon: Info },
  ];

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Profile Header Card */}
        <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-6 bg-white dark:bg-[#0E0E0E] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="relative">
                <Avatar src={user.avatarUrl} name={`${user.firstName} ${user.lastName}`} size="xl" isOnline />
                <label className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#080808]">
                  <Camera className="w-3.5 h-3.5" />
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              </div>
              <div>
                <h1 className="text-lg font-semibold">
                  {user.firstName} {user.lastName}
                </h1>
                <p className="text-sm font-mono-tabular text-[#8A8A8A]">@{user.username}</p>
                <p className="text-xs text-[#8A8A8A] mt-0.5">
                  {country.flag} {country.name}
                  {user.city ? ` · ${user.city}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedBlouIdUsername(user.username)}
                className="px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
              >
                <QrCode className="w-4 h-4" />
                <span>{t.profile.blouId}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(!editing)}
                className="px-3.5 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
              >
                {editing ? t.common.cancel : t.profile.editProfile}
              </button>
            </div>
          </div>

          {user.bio && !editing && <p className="text-sm text-[#080808] dark:text-neutral-200">{user.bio}</p>}

          {user.blouId && !editing && (
            <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#242424] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-wide text-[#8A8A8A]">MON BLOU ID</p>
                <p className="text-sm font-mono-tabular font-semibold tracking-wider text-[#080808] dark:text-white mt-0.5 select-all">
                  {user.blouId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(user.blouId || '');
                  setCopiedBlouId(true);
                  window.setTimeout(() => setCopiedBlouId(false), 1800);
                }}
                aria-label="Copier MON BLOU ID"
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors shrink-0"
              >
                {copiedBlouId ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t.common.copy}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {feedback && <p className="text-xs text-[#8A8A8A] font-medium">{feedback}</p>}

          {editing && (
            <form onSubmit={handleSaveProfile} className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">{t.auth.firstName}</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">{t.auth.lastName}</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">Username (@)</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">{t.auth.country}</label>
                  <button
                    type="button"
                    onClick={() => setSubPage({ type: 'country-edit' })}
                    className="w-full min-h-[40px] px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                  >
                    <span className="truncate">
                      {editCountry.flag} {editCountry.name} ({editCountry.dialCode})
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">{t.auth.cityOptional}</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#8A8A8A] mb-1">{t.auth.phoneOptional}</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#8A8A8A] mb-1">{t.profile.bio}</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
              >
                {saving ? t.common.loading : t.profile.save}
              </button>
            </form>
          )}
        </div>

        {/* Settings Layout */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-4 space-y-1">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isSubPageItem = item.id === 'country' || item.id === 'language';
              const active = !isSubPageItem && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'country') {
                      setSubPage({ type: 'country-settings' });
                    } else if (item.id === 'language') {
                      setSubPage({ type: 'language' });
                    } else {
                      setTab(item.id);
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-2 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                      : 'hover:bg-[#F5F5F5] dark:hover:bg-[#141414]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 shrink-0">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    {item.value && (
                      <span className="text-[11px] text-[#8A8A8A] truncate max-w-[140px]">
                        {item.value}
                      </span>
                    )}
                    <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={logout}
              className="w-full px-3.5 py-2.5 rounded-lg flex items-center gap-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 mt-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.profile.logout}</span>
            </button>
          </div>

          <div className="md:col-span-8 rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-5 bg-white dark:bg-[#0E0E0E] space-y-4">
            {(tab === 'overview' || tab === 'account') && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold">{t.profile.account}</h2>
                <div className="text-xs space-y-2 text-[#8A8A8A]">
                  <p>
                    Email privé : <span className="text-[#080808] dark:text-white font-medium">{user.email}</span> (vérifié)
                  </p>
                  <p>
                    Téléphone : <span className="text-[#080808] dark:text-white font-medium">{user.phone || 'Non renseigné'}</span>
                  </p>
                  <p>Inscrit le : {formatLocalDate(user.createdAt, language)}</p>
                </div>

                <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#242424] flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={handleExportData}
                    className="px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t.profile.exportData}</span>
                  </button>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-xs font-semibold text-red-600 inline-flex items-center gap-2"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{t.profile.deleteAccount}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDeleteAccount}
                        className="px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold"
                      >
                        Confirmer la suppression
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-3 py-2 text-xs text-[#8A8A8A]"
                      >
                        {t.common.cancel}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'privacy' && (
              <div className="space-y-5">
                <h2 className="text-base font-semibold">{t.profile.privacy}</h2>

                <div className="space-y-1.5">
                  {(
                    [
                      { key: 'privacyPhoto', label: 'Qui peut voir ma photo ?' },
                      { key: 'privacyOnline', label: 'Qui peut voir ma présence en ligne ?' },
                      { key: 'privacyLastSeen', label: 'Qui peut voir ma dernière connexion ?' },
                      { key: 'privacyGroupAdd', label: "Qui peut m'ajouter à un groupe ?" },
                      { key: 'privacyContactMe', label: 'Qui peut me contacter ?' },
                    ] as Array<{ key: PrivacySettingKey; label: string }>
                  ).map((row) => {
                    const currentVal = (settings as any)[row.key] as PrivacyAudience;
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => setSubPage({ type: 'privacy', key: row.key, label: row.label })}
                        className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-3 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                      >
                        <span className="text-xs font-medium truncate">{row.label}</span>
                        <span className="flex items-center gap-1.5 text-xs text-[#8A8A8A] shrink-0">
                          <span>{AUDIENCE_LABELS[currentVal] || currentVal}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    );
                  })}

                  <label className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs font-medium">Autoriser la recherche par numéro de téléphone</span>
                    <input
                      type="checkbox"
                      checked={settings.privacyPhoneSearch}
                      onChange={(e) => refreshSettings({ privacyPhoneSearch: e.target.checked })}
                      className="w-4 h-4 accent-[#080808] dark:accent-white"
                    />
                  </label>
                </div>

                {/* BLOU ID Biométrique (PARAMÈTRES → SÉCURITÉ → BLOU ID) */}
                <div className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Shield className="w-3.5 h-3.5" />
                    <span>Sécurité biométrique (BLOU ID)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSubPage({ type: 'biometric-blou-id' })}
                    className="w-full min-h-[52px] px-3.5 py-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-3 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                  >
                    <div>
                      <p className="text-xs font-semibold">{t.profile.biometricBlouId}</p>
                      <p className="text-[11px] text-[#8A8A8A] mt-0.5">{t.profile.biometricSubtitle}</p>
                    </div>
                    <span className="flex items-center gap-1.5 text-xs font-medium shrink-0">
                      <span className={settings.biometricEnabled ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-[#8A8A8A]'}>
                        {settings.biometricEnabled ? 'Configuré' : 'Non configuré'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#8A8A8A]" />
                    </span>
                  </button>
                </div>

                {/* App Lock PIN */}
                <div className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Verrouillage de l’application (PIN)</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      maxLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                      placeholder={settings.appLockPinHash ? 'Nouveau PIN (4-6 chiffres)' : 'Définir un code PIN'}
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (pinInput.length < 4) return;
                        await refreshSettings({ appLockPin: pinInput });
                        setPinInput('');
                        setFeedback('Code PIN activé.');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                    >
                      Activer
                    </button>
                    {settings.appLockPinHash && (
                      <button
                        type="button"
                        onClick={() => refreshSettings({ appLockPin: null })}
                        className="px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs"
                      >
                        Désactiver
                      </button>
                    )}
                  </div>
                </div>

                {/* Devices & Sessions */}
                <div className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] space-y-2">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>{t.profile.devices}</span>
                  </h3>
                  <div className="space-y-1.5">
                    {devices.map((d) => (
                      <div key={d.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-[#F5F5F5] dark:bg-[#141414]">
                        <div className="min-w-0">
                          <p className="font-medium truncate">
                            {d.deviceName} {d.isCurrent ? '(Cet appareil)' : ''}
                          </p>
                          <p className="text-[11px] text-[#8A8A8A]">
                            {d.platform} · {formatLocalDate(d.lastActiveAt, language)}
                          </p>
                        </div>
                        {!d.isCurrent && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/devices/${d.id}`, { method: 'DELETE' });
                              setDevices((prev) => prev.filter((x) => x.id !== d.id));
                            }}
                            className="text-red-600 text-[11px] font-medium"
                          >
                            Révoquer
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Blocked Users */}
                <div className="pt-4 border-t border-[#EAEAEA] dark:border-[#242424] space-y-2">
                  <h3 className="text-xs font-semibold">{t.profile.blockedUsers}</h3>
                  {blockedUsers.length === 0 ? (
                    <p className="text-xs text-[#8A8A8A]">Aucun utilisateur bloqué.</p>
                  ) : (
                    blockedUsers.map((b) => (
                      <div key={b.id} className="flex items-center justify-between text-xs py-1">
                        <span>
                          {b.firstName} {b.lastName} (@{b.username})
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/blocked/${b.id}`, { method: 'DELETE' });
                            setBlockedUsers((prev) => prev.filter((x) => x.id !== b.id));
                          }}
                          className="text-xs underline"
                        >
                          Débloquer
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'notifications' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold">{t.profile.notifications}</h2>
                  {notifPerm !== 'granted' && notifPerm !== 'unsupported' && (
                    <button
                      type="button"
                      onClick={requestPushPermission}
                      className="px-3 py-1.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                    >
                      Autoriser les notifications navigateur
                    </button>
                  )}
                </div>
                <div className="space-y-3">
                  {[
                    { key: 'notifyMessages', label: 'Nouveaux messages' },
                    { key: 'notifyVoice', label: 'Messages vocaux' },
                    { key: 'notifyCalls', label: 'Appels entrants et manqués' },
                    { key: 'notifyReactions', label: 'Réactions aux messages' },
                    { key: 'notifyCommunities', label: 'Invitations LIVE, Circles et activités' },
                  ].map((row) => (
                    <label key={row.key} className="flex items-center justify-between text-xs font-medium">
                      <span>{row.label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean((settings as any)[row.key])}
                        onChange={(e) => refreshSettings({ [row.key]: e.target.checked })}
                        className="w-4 h-4 accent-[#080808] dark:accent-white"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold">{t.profile.appearance}</h2>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => updateTheme('light')}
                    className={`p-4 rounded-xl border text-left ${
                      theme === 'light' ? 'border-[#080808] bg-[#F5F5F5]' : 'border-[#EAEAEA] dark:border-[#242424]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{t.profile.lightMode}</p>
                    <p className="text-xs text-[#8A8A8A] mt-0.5">Fond blanc #FFFFFF · Texte #080808</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateTheme('dark')}
                    className={`p-4 rounded-xl border text-left ${
                      theme === 'dark' ? 'border-white bg-[#161616]' : 'border-[#EAEAEA] dark:border-[#242424]'
                    }`}
                  >
                    <p className="text-sm font-semibold">{t.profile.darkMode}</p>
                    <p className="text-xs text-[#8A8A8A] mt-0.5">Noir profond #080808 · Texte #FFFFFF</p>
                  </button>
                </div>
              </div>
            )}

            {tab === 'storage' && (
              <div className="space-y-4">
                <h2 className="text-base font-semibold">{t.profile.storageAndConnect}</h2>
                <p className="text-xs text-[#8A8A8A]">{t.profile.blouConnectDesc}</p>

                <label className="flex items-center justify-between text-xs font-medium pt-2">
                  <span>{t.profile.blouConnect}</span>
                  <input
                    type="checkbox"
                    checked={settings.blouConnectEnabled}
                    onChange={(e) => refreshSettings({ blouConnectEnabled: e.target.checked })}
                    className="w-4 h-4 accent-[#080808] dark:accent-white"
                  />
                </label>

                <label className="flex items-center justify-between text-xs font-medium">
                  <span>Téléchargement manuel des médias reçus</span>
                  <input
                    type="checkbox"
                    checked={settings.manualMediaDownload}
                    onChange={(e) => refreshSettings({ manualMediaDownload: e.target.checked })}
                    className="w-4 h-4 accent-[#080808] dark:accent-white"
                  />
                </label>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span>Qualité de compression image</span>
                    <span className="font-mono-tabular">{settings.imageCompressionQuality}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={90}
                    step={5}
                    value={settings.imageCompressionQuality}
                    onChange={(e) => refreshSettings({ imageCompressionQuality: Number(e.target.value) })}
                    className="w-full accent-[#080808] dark:accent-white"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setSubPage({ type: 'video-quality' })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-3 text-xs hover:border-[#080808] dark:hover:border-white transition-colors"
                >
                  <span className="font-medium">Qualité vidéo</span>
                  <span className="flex items-center gap-1.5 text-[#8A8A8A] shrink-0">
                    <span>{settings.videoQuality === 'low' ? 'Économie (bas débit)' : 'Standard'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>
            )}

            {tab === 'help' && (
              <div className="space-y-3 text-xs text-[#8A8A8A] leading-relaxed">
                <h2 className="text-base font-semibold text-[#080808] dark:text-white">{t.profile.help}</h2>
                <p>
                  Utilisez la recherche internationale par <span className="font-mono-tabular">@username</span> ou QR Code depuis l’Accueil pour retrouver vos contacts partout dans le monde.
                </p>
                <p>
                  En cas de connexion instable, activez <strong>BLOU Connect</strong> dans Stockage : vos messages saisis hors connexion sont conservés en file d’attente et synchronisés automatiquement dès le retour du réseau.
                </p>
              </div>
            )}

            {tab === 'about' && (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <img
                    src="/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg"
                    alt="Logo officiel BLOU"
                    className="w-12 h-12 rounded-xl object-cover border border-[#EAEAEA] dark:border-[#242424]"
                  />
                  <div>
                    <h2 className="font-billabong text-2xl leading-none">BLOU</h2>
                    <p className="text-xs text-[#8A8A8A] mt-1">{t.slogan}</p>
                  </div>
                </div>
                <p className="text-xs text-[#8A8A8A] leading-relaxed">
                  Application internationale de messagerie temps réel, appels audio/vidéo WebRTC, BLOU Circles et BLOU LIVE.
                </p>
                <p className="text-xs text-[#8A8A8A]">
                  Les échanges sont sécurisés par authentification serveur, contrôle d’accès strict et politiques SQL/RLS préparées dans <span className="font-mono-tabular">supabase/schema.sql</span>.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
