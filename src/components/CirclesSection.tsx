import {
  Activity,
  ArrowLeft,
  ChevronRight,
  EyeOff,
  FileText,
  FolderOpen,
  Globe,
  ImagePlus,
  Lock,
  LogOut,
  Orbit,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { formatLocalDate, getCountryByIso } from '../data/countries';
import { apiFetch, uploadMediaFile } from '../services/api';
import type { Circle, CircleCategory, CirclePrivacy, CircleTab } from '../types/blou';
import { Avatar } from './Avatar';
import { CircleCategoryPickerPage } from './CircleCategoryPickerPage';
import { OptionPickerPage } from './OptionPickerPage';

const CIRCLE_ACCENT_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#080808', label: 'Noir BLOU' },
  { hex: '#3F3F46', label: 'Graphite' },
  { hex: '#475569', label: 'Ardoise' },
  { hex: '#0F766E', label: 'Émeraude' },
  { hex: '#1D4ED8', label: 'Cobalt' },
  { hex: '#4338CA', label: 'Indigo' },
  { hex: '#B45309', label: 'Ambre' },
  { hex: '#9F1239', label: 'Bordeaux' },
];

const CIRCLE_PRIVACIES: CirclePrivacy[] = ['private', 'hidden', 'discoverable'];

function PrivacyIcon({ privacy, className }: { privacy: CirclePrivacy; className?: string }) {
  if (privacy === 'hidden') return <EyeOff className={className} />;
  if (privacy === 'discoverable') return <Globe className={className} />;
  return <Lock className={className} />;
}

export function CirclesSection() {
  const { user, t, language, circles, refreshCircles, setSelectedBlouIdUsername } = useBlou();

  const [viewFilter, setViewFilter] = useState<'mine' | 'discover'>('mine');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCircleId, setSelectedCircleId] = useState<string | null>(null);
  const [detailedCircle, setDetailedCircle] = useState<Circle | null>(null);
  const [activeTab, setActiveTab] = useState<CircleTab>('publications');

  // Create modal state
  const [showCreate, setShowCreate] = useState(false);
  const [activePicker, setActivePicker] = useState<'none' | 'category' | 'color' | 'privacy'>('none');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CircleCategory>('community');
  const [accentColor, setAccentColor] = useState<string>('#080808');
  const [privacy, setPrivacy] = useState<CirclePrivacy>('private');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Action feedback / confirmation
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    refreshCircles().catch(() => {});
  }, [refreshCircles]);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  useEffect(() => {
    if (!selectedCircleId) {
      setDetailedCircle(null);
      setConfirmDelete(false);
      return;
    }
    setActiveTab('publications');
    setConfirmDelete(false);
    apiFetch<{ circle: Circle }>(`/api/circles/${selectedCircleId}`)
      .then((res) => setDetailedCircle(res.circle))
      .catch(() => {
        setDetailedCircle(null);
      });
  }, [selectedCircleId]);

  const activeCircle = useMemo(() => {
    if (!selectedCircleId) return null;
    if (detailedCircle && detailedCircle.id === selectedCircleId) return detailedCircle;
    return circles.find((c) => c.id === selectedCircleId) || null;
  }, [selectedCircleId, detailedCircle, circles]);

  const myCircles = useMemo(() => circles.filter((c) => c.isMember), [circles]);
  const discoverableCircles = useMemo(() => circles.filter((c) => c.privacy === 'discoverable'), [circles]);

  const displayedCircles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = q
      ? circles
      : viewFilter === 'mine'
      ? myCircles
      : discoverableCircles;

    if (!q) return base;
    return base.filter((c) => {
      const catLabel = t.circles.categories[c.category]?.toLowerCase() || '';
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        catLabel.includes(q)
      );
    });
  }, [circles, myCircles, discoverableCircles, viewFilter, searchQuery, t]);

  const resetCreateForm = () => {
    setName('');
    setDescription('');
    setCategory('community');
    setAccentColor('#080808');
    setPrivacy('private');
    setCoverFile(null);
    setFormError(null);
    setActivePicker('none');
  };

  const handleCreateCircle = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setFormError('Le nom du Circle doit contenir au moins 2 caractères.');
      return;
    }

    setSubmitting(true);
    try {
      let coverUrl: string | null = null;
      if (coverFile) {
        const uploaded = await uploadMediaFile(coverFile);
        coverUrl = uploaded.url;
      }

      const res = await apiFetch<{ circle: Circle }>('/api/circles', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim(),
          coverUrl,
          category,
          accentColor,
          privacy,
        }),
      });

      await refreshCircles();
      setShowCreate(false);
      resetCreateForm();
      setSelectedCircleId(res.circle.id);
      setDetailedCircle(res.circle);
    } catch (err: any) {
      setFormError(err.message || 'Impossible de créer le Circle.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinCircle = async (circleId: string) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ circle: Circle }>(`/api/circles/${circleId}/join`, {
        method: 'POST',
      });
      await refreshCircles();
      if (selectedCircleId === circleId) {
        setDetailedCircle(res.circle);
      }
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleLeaveCircle = async (circleId: string) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/circles/${circleId}/leave`, { method: 'POST' });
      await refreshCircles();
      setSelectedCircleId(null);
      setDetailedCircle(null);
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteCircle = async (circleId: string) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/circles/${circleId}`, { method: 'DELETE' });
      await refreshCircles();
      setSelectedCircleId(null);
      setDetailedCircle(null);
      setConfirmDelete(false);
    } catch (err: any) {
      setFeedback(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const selectedAccentObj =
    CIRCLE_ACCENT_COLORS.find((c) => c.hex === accentColor) || CIRCLE_ACCENT_COLORS[0];

  // =========================================================================
  // DEDICATED SUB-PAGES (CATEGORY · ACCENT COLOR · PRIVACY)
  // =========================================================================
  if (activePicker === 'category') {
    return (
      <CircleCategoryPickerPage
        selectedCategory={category}
        onSelect={(nextCategory) => {
          setCategory(nextCategory);
          setActivePicker('none');
        }}
        onBack={() => setActivePicker('none')}
      />
    );
  }

  if (activePicker === 'color') {
    return (
      <OptionPickerPage
        title={t.circles.accentColor}
        subtitle="Choisissez la couleur d’identification de ce Circle"
        searchable
        searchPlaceholder="Rechercher une couleur..."
        selectedValue={accentColor}
        options={CIRCLE_ACCENT_COLORS.map((c) => ({
          value: c.hex,
          label: c.label,
          meta: c.hex,
          swatchHex: c.hex,
        }))}
        onSelect={(nextColor) => {
          setAccentColor(nextColor);
          setActivePicker('none');
        }}
        onBack={() => setActivePicker('none')}
      />
    );
  }

  if (activePicker === 'privacy') {
    return (
      <OptionPickerPage<CirclePrivacy>
        title={t.circles.privacy}
        subtitle="Définissez la visibilité et les conditions d’accès"
        selectedValue={privacy}
        options={CIRCLE_PRIVACIES.map((p) => ({
          value: p,
          label: t.circles.privacyLabels[p],
          description: t.circles.privacyDescs[p],
          icon: p === 'hidden' ? EyeOff : p === 'discoverable' ? Globe : Lock,
        }))}
        onSelect={(nextPrivacy) => {
          setPrivacy(nextPrivacy);
          setActivePicker('none');
        }}
        onBack={() => setActivePicker('none')}
      />
    );
  }

  // =========================================================================
  // CIRCLE DETAIL WORKSPACE (4 TABS ONLY — NO CHAT)
  // =========================================================================
  if (activeCircle) {
    const circleTabs: Array<{
      id: CircleTab;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      count?: number;
    }> = [
      { id: 'publications', label: t.circles.tabs.publications, icon: FileText },
      { id: 'files', label: t.circles.tabs.files, icon: FolderOpen },
      { id: 'activities', label: t.circles.tabs.activities, icon: Activity },
      { id: 'members', label: t.circles.tabs.members, icon: Users, count: activeCircle.memberCount },
    ];

    const ownerMember = activeCircle.members.find((m) => m.role === 'owner');

    return (
      <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-[#080808]">
        <div className="max-w-5xl mx-auto pb-8">
          {/* Top bar back navigation */}
          <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#080808]/95 backdrop-blur-xs border-b border-[#EAEAEA] dark:border-[#242424] px-4 md:px-8 py-3 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedCircleId(null)}
              className="inline-flex items-center gap-2 text-xs font-semibold min-h-[40px] pr-3 text-[#080808] dark:text-white hover:opacity-75 transition-opacity"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.circles.backToCircles}</span>
            </button>

            <div className="flex items-center gap-2">
              {!activeCircle.isMember && activeCircle.privacy === 'discoverable' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleJoinCircle(activeCircle.id)}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold disabled:opacity-50"
                >
                  {t.circles.join}
                </button>
              )}

              {activeCircle.isMember && activeCircle.myRole !== 'owner' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleLeaveCircle(activeCircle.id)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] inline-flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.circles.leave}</span>
                </button>
              )}

              {activeCircle.myRole === 'owner' && (
                !confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.circles.deleteCircle}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleDeleteCircle(activeCircle.id)}
                      className="min-h-[40px] px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold"
                    >
                      {t.common.confirm}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[40px] px-2.5 py-2 text-xs text-[#8A8A8A]"
                    >
                      {t.common.cancel}
                    </button>
                  </div>
                )
              )}
            </div>
          </div>

          {feedback && (
            <div className="px-4 md:px-8 pt-3">
              <p className="text-xs text-red-600">{feedback}</p>
            </div>
          )}

          {/* Circle Cover & Identity Header */}
          <div className="px-4 md:px-8 pt-5">
            <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] overflow-hidden bg-white dark:bg-[#0E0E0E]">
              <div className="h-[3px] w-full" style={{ backgroundColor: activeCircle.accentColor }} />
              {activeCircle.coverUrl ? (
                <div className="h-44 sm:h-56 w-full bg-[#F5F5F5] dark:bg-[#141414] overflow-hidden">
                  <img
                    src={activeCircle.coverUrl}
                    alt={activeCircle.name}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="h-28 sm:h-36 w-full bg-[#F5F5F5] dark:bg-[#141414] flex items-center justify-center border-b border-[#EAEAEA] dark:border-[#242424]">
                  <div className="flex items-center gap-3 text-[#8A8A8A]">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: activeCircle.accentColor }}
                    />
                    <Orbit className="w-7 h-7 text-[#080808] dark:text-white opacity-70" />
                  </div>
                </div>
              )}

              <div className="p-5 sm:p-6 space-y-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-[#8A8A8A]">
                  <span className="inline-flex items-center gap-1.5 text-[#080808] dark:text-white">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: activeCircle.accentColor }}
                    />
                    {t.circles.categories[activeCircle.category]}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 tracking-wide">
                    <PrivacyIcon privacy={activeCircle.privacy} className="w-3.5 h-3.5" />
                    {t.circles.privacyLabels[activeCircle.privacy]}
                  </span>
                  <span>·</span>
                  <span className="font-mono-tabular">
                    {activeCircle.memberCount}{' '}
                    {activeCircle.memberCount <= 1 ? t.circles.memberSingular : t.circles.membersCount}
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#080808] dark:text-white">
                  {activeCircle.name}
                </h1>

                {activeCircle.description && (
                  <p className="text-sm text-[#8A8A8A] leading-relaxed max-w-3xl">
                    {activeCircle.description}
                  </p>
                )}
              </div>

              {/* Strictly 4 Tabs: PUBLICATIONS · FICHIERS · ACTIVITÉS · MEMBRES */}
              <div className="border-t border-[#EAEAEA] dark:border-[#242424] px-2 sm:px-6 flex items-center gap-1 overflow-x-auto">
                {circleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative min-h-[46px] px-3.5 sm:px-4 py-3 text-xs font-semibold tracking-wide inline-flex items-center gap-2 whitespace-nowrap transition-colors border-b-2 ${
                        active
                          ? 'border-[#080808] dark:border-white text-[#080808] dark:text-white'
                          : 'border-transparent text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                      {typeof tab.count === 'number' && (
                        <span className="font-mono-tabular text-[11px] opacity-75">{tab.count}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tab Content */}
          <div className="px-4 md:px-8 pt-6">
            {activeTab === 'publications' && (
              <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-8 sm:p-12 text-center space-y-2.5 bg-white dark:bg-[#0E0E0E]">
                <FileText className="w-8 h-8 mx-auto text-[#8A8A8A]" />
                <h2 className="text-sm font-semibold text-[#080808] dark:text-white">
                  {t.circles.tabs.publications}
                </h2>
                <p className="text-xs text-[#8A8A8A] max-w-md mx-auto leading-relaxed">
                  Aucune publication pour le moment. Dans BLOU Circles, les échanges se font exclusivement via des publications, commentaires et réactions structurées.
                </p>
              </div>
            )}

            {activeTab === 'files' && (
              <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-8 sm:p-12 text-center space-y-2.5 bg-white dark:bg-[#0E0E0E]">
                <FolderOpen className="w-8 h-8 mx-auto text-[#8A8A8A]" />
                <h2 className="text-sm font-semibold text-[#080808] dark:text-white">
                  {t.circles.tabs.files}
                </h2>
                <p className="text-xs text-[#8A8A8A] max-w-md mx-auto leading-relaxed">
                  Aucun fichier partagé dans ce Circle pour le moment.
                </p>
              </div>
            )}

            {activeTab === 'activities' && (
              <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] divide-y divide-[#EAEAEA] dark:divide-[#242424] bg-white dark:bg-[#0E0E0E]">
                <div className="px-5 py-4 flex items-start gap-3">
                  <Activity className="w-4 h-4 text-[#8A8A8A] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#080808] dark:text-white">
                      Création du Circle « {activeCircle.name} »
                    </p>
                    <p className="text-[11px] text-[#8A8A8A] mt-0.5">
                      {ownerMember
                        ? `Par ${ownerMember.profile.firstName} ${ownerMember.profile.lastName} (@${ownerMember.profile.username}) · `
                        : ''}
                      {formatLocalDate(activeCircle.createdAt, language)}
                    </p>
                  </div>
                </div>

                {activeCircle.isMember &&
                  activeCircle.members
                    .filter((m) => m.role !== 'owner')
                    .map((m) => (
                      <div key={m.userId} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            src={m.profile.avatarUrl}
                            name={`${m.profile.firstName} ${m.profile.lastName}`}
                            size="sm"
                          />
                          <p className="text-xs truncate">
                            <span className="font-semibold">
                              {m.profile.firstName} {m.profile.lastName}
                            </span>{' '}
                            <span className="text-[#8A8A8A]">a rejoint le Circle</span>
                          </p>
                        </div>
                        <span className="text-[11px] text-[#8A8A8A] font-mono-tabular shrink-0">
                          {formatLocalDate(m.joinedAt, language)}
                        </span>
                      </div>
                    ))}
              </div>
            )}

            {activeTab === 'members' && (
              <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0E0E0E] overflow-hidden">
                {!activeCircle.isMember ? (
                  <div className="p-8 sm:p-10 text-center space-y-3">
                    <Users className="w-7 h-7 mx-auto text-[#8A8A8A]" />
                    <p className="text-xs text-[#8A8A8A]">
                      Rejoignez ce Circle pour consulter la liste complète des membres.
                    </p>
                    {activeCircle.privacy === 'discoverable' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleJoinCircle(activeCircle.id)}
                        className="min-h-[40px] px-4 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                      >
                        {t.circles.join}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[#EAEAEA] dark:divide-[#242424]">
                    {activeCircle.members.map((member) => {
                      const ctry = getCountryByIso(member.profile.countryCode);
                      const roleLabel =
                        member.role === 'owner'
                          ? 'Fondateur'
                          : member.role === 'admin'
                          ? 'Administrateur'
                          : 'Membre';
                      return (
                        <button
                          key={member.userId}
                          type="button"
                          onClick={() => setSelectedBlouIdUsername(member.profile.username)}
                          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar
                              src={member.profile.avatarUrl}
                              name={`${member.profile.firstName} ${member.profile.lastName}`}
                              size="md"
                              isOnline={member.profile.isOnline}
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate">
                                {member.profile.firstName} {member.profile.lastName}
                                {member.userId === user?.id ? ' (Vous)' : ''}
                              </p>
                              <p className="text-xs text-[#8A8A8A] truncate">
                                <span className="font-mono-tabular">@{member.profile.username}</span> · {ctry.flag}{' '}
                                {ctry.name}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-medium text-[#8A8A8A] shrink-0">{roleLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CIRCLES LIST & SEARCH VIEW
  // =========================================================================
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6 pb-4">
        {/* Top Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">{t.circles.title}</h1>
            <p className="text-xs text-[#8A8A8A] mt-0.5">{t.circles.subtitle}</p>
          </div>

          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setShowCreate(true);
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t.circles.createCircle}</span>
          </button>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center border-b border-[#EAEAEA] dark:border-[#242424] gap-6">
            <button
              type="button"
              onClick={() => setViewFilter('mine')}
              className={`min-h-[42px] pb-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-2 ${
                viewFilter === 'mine' && !searchQuery.trim()
                  ? 'border-[#080808] dark:border-white text-[#080808] dark:text-white'
                  : 'border-transparent text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white'
              }`}
            >
              <span>{t.circles.myCircles}</span>
              <span className="font-mono-tabular text-[11px]">{myCircles.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('discover')}
              className={`min-h-[42px] pb-2.5 text-xs font-semibold border-b-2 transition-colors inline-flex items-center gap-2 ${
                viewFilter === 'discover' && !searchQuery.trim()
                  ? 'border-[#080808] dark:border-white text-[#080808] dark:text-white'
                  : 'border-transparent text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white'
              }`}
            >
              <span>{t.circles.discover}</span>
              <span className="font-mono-tabular text-[11px]">{discoverableCircles.length}</span>
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.circles.searchPlaceholder}
              className="w-full min-h-[42px] pl-9 pr-8 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={t.common.close}
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {feedback && <p className="text-xs text-red-600">{feedback}</p>}

        {/* Circles Grid */}
        {displayedCircles.length === 0 ? (
          <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-10 sm:p-14 text-center space-y-4 bg-white dark:bg-[#0E0E0E]">
            <Orbit className="w-9 h-9 mx-auto text-[#8A8A8A]" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#080808] dark:text-white">
                {viewFilter === 'mine' && !searchQuery.trim() ? t.circles.emptyMyCircles : t.circles.emptyDiscover}
              </p>
              <p className="text-xs text-[#8A8A8A]">
                Créez un espace communautaire structuré autour de publications, fichiers et activités.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetCreateForm();
                setShowCreate(true);
              }}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>{t.circles.createCircle}</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayedCircles.map((circle) => (
              <article
                key={circle.id}
                onClick={() => setSelectedCircleId(circle.id)}
                className="group cursor-pointer rounded-2xl border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-white dark:bg-[#0E0E0E] overflow-hidden flex flex-col transition-colors"
              >
                <div className="h-[3px] w-full shrink-0" style={{ backgroundColor: circle.accentColor }} />

                {circle.coverUrl ? (
                  <div className="h-32 w-full bg-[#F5F5F5] dark:bg-[#141414] overflow-hidden shrink-0">
                    <img
                      src={circle.coverUrl}
                      alt={circle.name}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  </div>
                ) : (
                  <div className="h-24 w-full bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-center shrink-0">
                    <Orbit className="w-6 h-6 text-[#8A8A8A]" />
                  </div>
                )}

                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#8A8A8A]">
                      <span className="inline-flex items-center gap-1.5 font-medium truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: circle.accentColor }}
                        />
                        {t.circles.categories[circle.category]}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium tracking-wide shrink-0">
                        <PrivacyIcon privacy={circle.privacy} className="w-3 h-3" />
                        {t.circles.privacyLabels[circle.privacy]}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-[#080808] dark:text-white truncate">
                      {circle.name}
                    </h2>

                    <p className="text-xs text-[#8A8A8A] line-clamp-2 min-h-[32px]">
                      {circle.description || 'Espace communautaire BLOU Circles'}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2">
                    <span className="text-xs text-[#8A8A8A] font-mono-tabular inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      {circle.memberCount} {circle.memberCount <= 1 ? t.circles.memberSingular : t.circles.membersCount}
                    </span>

                    {!circle.isMember && circle.privacy === 'discoverable' ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleJoinCircle(circle.id);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                      >
                        {t.circles.join}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-[#080808] dark:text-white">Ouvrir →</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* CREATE CIRCLE MODAL */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#111111] border border-[#EAEAEA] dark:border-[#242424] overflow-hidden">
            <div className="shrink-0 px-5 py-4 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
              <span className="text-sm font-semibold inline-flex items-center gap-2">
                <Orbit className="w-4 h-4" />
                {t.circles.createCircle}
              </span>
              <button
                type="button"
                aria-label={t.common.close}
                onClick={() => setShowCreate(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCircle} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
              {formError && <p className="text-xs text-red-600 font-medium">{formError}</p>}

              {/* Cover Image Upload */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.cover}</label>
                {coverPreviewUrl ? (
                  <div className="relative h-36 rounded-xl overflow-hidden border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#181818]">
                    <img src={coverPreviewUrl} alt="Aperçu couverture" className="w-full h-full object-cover" />
                    <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                      <label className="px-2.5 py-1.5 rounded-lg bg-[#080808]/85 text-white text-[11px] font-semibold cursor-pointer">
                        {t.circles.changeCover}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setCoverFile(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/90 text-[#080808] text-[11px] font-semibold"
                      >
                        {t.circles.removeCover}
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 h-24 rounded-xl border border-dashed border-[#D4D4D4] dark:border-[#333333] bg-[#FAFAFA] dark:bg-[#151515] hover:border-[#080808] dark:hover:border-white cursor-pointer text-xs text-[#8A8A8A] transition-colors">
                    <ImagePlus className="w-4 h-4" />
                    <span>{t.circles.uploadCover}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* Circle Name */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.name}</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. Design & Architecture Kinshasa"
                  className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                />
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.description}</label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Décrivez l’objet et les thématiques de ce Circle..."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
                />
              </div>

              {/* Category Sub-page Trigger */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.category}</label>
                <button
                  type="button"
                  onClick={() => setActivePicker('category')}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{t.circles.categories[category]}</p>
                    <p className="text-[11px] text-[#8A8A8A] truncate">{t.circles.categoryDescs[category]}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
                </button>
              </div>

              {/* Identification Color Sub-page Trigger */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.accentColor}</label>
                <button
                  type="button"
                  onClick={() => setActivePicker('color')}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full border border-[#EAEAEA] dark:border-[#242424] shrink-0"
                      style={{ backgroundColor: selectedAccentObj.hex }}
                    />
                    <span className="text-sm font-medium truncate">{selectedAccentObj.label}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
                </button>
              </div>

              {/* Privacy Sub-page Trigger */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#8A8A8A]">{t.circles.privacy}</label>
                <button
                  type="button"
                  onClick={() => setActivePicker('privacy')}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <PrivacyIcon privacy={privacy} className="w-4 h-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold tracking-wide">
                        {t.circles.privacyLabels[privacy]}
                      </span>
                      <span className="block text-[11px] text-[#8A8A8A] truncate">
                        {t.circles.privacyDescs[privacy]}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
                </button>
              </div>

              <div className="pt-2 pb-safe">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] py-2.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold disabled:opacity-50"
                >
                  {submitting ? t.common.loading : t.circles.createCircle}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
