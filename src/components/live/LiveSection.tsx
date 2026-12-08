import {
  Bell,
  BellOff,
  ChevronRight,
  Radio,
  Search,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useReducer, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import {
  INITIAL_LIVE_STATE,
  LiveParticipantService,
  LiveService,
  liveWorkspaceReducer,
} from '../../services/live';
import type { LiveCategory, LiveInvitation, LiveSession } from '../../types/blou';
import { Avatar } from '../Avatar';
import { OptionPickerPage } from '../OptionPickerPage';
import { LiveBroadcastStudio } from './LiveBroadcastStudio';
import { LiveCard } from './LiveCard';
import { LivePreparePage } from './LivePreparePage';
import { LiveViewerPage } from './LiveViewerPage';

const LIVE_CATEGORY_KEYS: LiveCategory[] = [
  'general',
  'technology',
  'entrepreneurship',
  'culture',
  'education',
  'entertainment',
  'business',
  'wellness',
  'gaming',
  'news',
];

export function LiveSection() {
  const {
    user,
    t,
    wsSignalListeners,
    pendingLiveId,
    setPendingLiveId,
    setSelectedBlouIdUsername,
  } = useBlou();

  const [state, dispatch] = useReducer(liveWorkspaceReducer, INITIAL_LIVE_STATE);
  const [view, setView] = useState<'home' | 'prepare' | 'studio' | 'viewer' | 'category-filter'>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LiveCategory>('all');
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  const loadOverview = useCallback(async (q?: string, cat?: 'all' | LiveCategory) => {
    dispatch({ type: 'SET_LOADING_OVERVIEW', loading: true });
    dispatch({ type: 'SET_ERROR', error: null });
    try {
      const overview = await LiveService.getOverview({ q, category: cat });
      dispatch({ type: 'SET_OVERVIEW', overview });
    } catch (err: any) {
      dispatch({ type: 'SET_ERROR', error: err?.message || 'Impossible de charger BLOU LIVE.' });
    } finally {
      dispatch({ type: 'SET_LOADING_OVERVIEW', loading: false });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadOverview(searchQuery, categoryFilter);
    }, searchQuery.trim() ? 240 : 0);
    return () => window.clearTimeout(timer);
  }, [searchQuery, categoryFilter, loadOverview]);

  const openSession = useCallback(
    (session: LiveSession, forceMode?: 'studio' | 'viewer') => {
      dispatch({ type: 'SET_SESSION', session });
      const isCreator = session.creatorId === user?.id;
      const isJoinedParticipant = session.participants.some(
        (p) => p.userId === user?.id && p.status === 'joined'
      );
      if (forceMode) {
        setView(forceMode);
      } else if (isCreator || isJoinedParticipant) {
        setView('studio');
      } else {
        setView('viewer');
      }
    },
    [user?.id]
  );

  const openSessionById = useCallback(
    async (liveId: string, forceMode?: 'studio' | 'viewer') => {
      dispatch({ type: 'SET_ERROR', error: null });
      try {
        const session = await LiveService.getSession(liveId);
        openSession(session, forceMode);
      } catch (err: any) {
        dispatch({ type: 'SET_ERROR', error: err?.message || 'Impossible d’ouvrir ce LIVE.' });
      }
    },
    [openSession]
  );

  // Handle deep-link ?live=<id> or notification click
  useEffect(() => {
    if (!pendingLiveId) return;
    const id = pendingLiveId;
    setPendingLiveId(null);
    openSessionById(id);
  }, [pendingLiveId, setPendingLiveId, openSessionById]);

  // Keep overview reactive to real-time WS signals
  useEffect(() => {
    const onSignal = (event: string, payload: any) => {
      if (event === 'live:invitation' && payload) {
        dispatch({ type: 'ADD_INVITATION', invitation: payload as LiveInvitation });
      } else if (event === 'live:status' && payload?.liveId) {
        dispatch({
          type: 'PATCH_SESSION_STATUS',
          liveId: payload.liveId,
          status: payload.status,
          startedAt: payload.startedAt,
          endedAt: payload.endedAt,
        });
        if (view === 'home') {
          loadOverview(searchQuery, categoryFilter);
        }
      } else if (event === 'live:viewers' && payload?.liveId) {
        dispatch({
          type: 'PATCH_VIEWER_COUNT',
          liveId: payload.liveId,
          viewerCount: payload.viewerCount,
        });
      }
    };
    wsSignalListeners.current.add(onSignal);
    return () => {
      wsSignalListeners.current.delete(onSignal);
    };
  }, [wsSignalListeners, view, searchQuery, categoryFilter, loadOverview]);

  const handleToggleFollowCreator = async (creatorId: string) => {
    try {
      const res = await LiveService.toggleFollowCreator(creatorId);
      dispatch({
        type: 'UPDATE_CREATOR_FOLLOW',
        creatorId,
        isFollowing: res.isFollowing,
        followerCount: res.followerCount,
      });
    } catch (err: any) {
      dispatch({ type: 'SET_ERROR', error: err?.message || 'Action impossible.' });
    }
  };

  const handleToggleReminder = async (liveId: string) => {
    try {
      await LiveService.toggleScheduleReminder(liveId);
      await loadOverview(searchQuery, categoryFilter);
    } catch (err: any) {
      dispatch({ type: 'SET_ERROR', error: err?.message || 'Action impossible.' });
    }
  };

  const handleRespondInvitation = async (inv: LiveInvitation, action: 'accept' | 'decline') => {
    setRespondingInviteId(inv.id);
    dispatch({ type: 'SET_ERROR', error: null });
    try {
      const res = await LiveParticipantService.respondToInvitation(inv.id, action);
      await loadOverview(searchQuery, categoryFilter);
      if (action === 'accept') {
        openSession(res.live, 'studio');
      }
    } catch (err: any) {
      dispatch({ type: 'SET_ERROR', error: err?.message || 'Impossible de répondre à l’invitation.' });
    } finally {
      setRespondingInviteId(null);
    }
  };

  if (view === 'category-filter') {
    return (
      <OptionPickerPage<'all' | LiveCategory>
        title={t.live.fieldCategory}
        subtitle="Filtrer les créateurs et directs par catégorie"
        searchable
        searchPlaceholder="Rechercher une catégorie..."
        selectedValue={categoryFilter}
        options={[
          { value: 'all', label: t.live.allCategories },
          ...LIVE_CATEGORY_KEYS.map((cat) => ({
            value: cat,
            label: t.live.categories[cat],
          })),
        ]}
        onSelect={(val) => {
          setCategoryFilter(val);
          setView('home');
        }}
        onBack={() => setView('home')}
      />
    );
  }

  if (view === 'prepare') {
    return (
      <LivePreparePage
        onBack={() => setView('home')}
        onSessionReady={(session) => {
          loadOverview(searchQuery, categoryFilter);
          openSession(session, 'studio');
        }}
      />
    );
  }

  if (view === 'studio' && state.currentSession) {
    return (
      <LiveBroadcastStudio
        initialSession={state.currentSession}
        onBack={() => {
          setView('home');
          dispatch({ type: 'SET_SESSION', session: null });
          loadOverview(searchQuery, categoryFilter);
        }}
        onSessionChange={(updated) => {
          dispatch({ type: 'SET_SESSION', session: updated });
        }}
      />
    );
  }

  if (view === 'viewer' && state.currentSession) {
    const matchingInvite = state.overview.myInvitations.find(
      (i) => i.liveId === state.currentSession?.id && i.status === 'pending'
    );
    return (
      <LiveViewerPage
        initialSession={state.currentSession}
        pendingInvitation={matchingInvite || null}
        onBack={() => {
          setView('home');
          dispatch({ type: 'SET_SESSION', session: null });
          loadOverview(searchQuery, categoryFilter);
        }}
        onAcceptedAsGuest={(updated) => {
          loadOverview(searchQuery, categoryFilter);
          openSession(updated, 'studio');
        }}
        onSessionUpdated={(updated) => {
          dispatch({ type: 'SET_SESSION', session: updated });
        }}
      />
    );
  }

  const { activeLives, popularLives, scheduledLives, discoverCreators, mySessions, myInvitations } =
    state.overview;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808] overflow-hidden">
      {/* Header BLOU LIVE + Primary CTA */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] px-4 md:px-8 py-4 space-y-3">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Radio className="w-5 h-5 shrink-0" />
              <h1 className="text-xl font-semibold tracking-tight truncate">{t.live.title}</h1>
            </div>
            <p className="text-xs text-[#8A8A8A] mt-0.5 truncate">{t.live.subtitle}</p>
          </div>

          <button
            type="button"
            onClick={() => setView('prepare')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity shrink-0"
          >
            <Radio className="w-4 h-4" />
            <span>{t.live.startLive}</span>
          </button>
        </div>

        {/* Search & Category Sub-page Filter */}
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.live.searchPlaceholder}
              className="w-full min-h-[44px] pl-10 pr-9 py-2 text-sm rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t.common.close}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setView('category-filter')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white text-xs font-medium inline-flex items-center justify-between sm:justify-start gap-2.5 shrink-0 transition-colors"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#8A8A8A] shrink-0" />
              <span className="truncate">
                {categoryFilter === 'all' ? t.live.allCategories : t.live.categories[categoryFilter]}
              </span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#8A8A8A] shrink-0" />
          </button>
        </div>
      </div>

      {/* Scrollable Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-6">
        <div className="max-w-6xl mx-auto space-y-8 pb-8">
          {state.error && (
            <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
              <span>{state.error}</span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'SET_ERROR', error: null })}
                className="shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending Guest Invitations */}
          {myInvitations.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.invitationsTitle}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {myInvitations.map((inv) => {
                  const inviterName = inv.inviter
                    ? `${inv.inviter.firstName} ${inv.inviter.lastName}`.trim()
                    : 'Créateur BLOU';
                  return (
                    <div
                      key={inv.id}
                      className="rounded-2xl border border-[#080808] dark:border-white bg-[#FAFAFA] dark:bg-[#111111] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <Avatar src={inv.inviter?.avatarUrl} name={inviterName} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{inv.liveTitle || 'BLOU LIVE'}</p>
                          <p className="text-[11px] text-[#8A8A8A] truncate mt-0.5">
                            Invitation de {inviterName} · {inv.role === 'cohost' ? 'Co-hôte' : 'Invité'}
                          </p>
                          <p className="text-[11px] text-[#8A8A8A] mt-1">
                            {inv.canPublishAudio ? 'Audio autorisé' : 'Audio coupé'} ·{' '}
                            {inv.canPublishVideo ? 'Vidéo autorisée' : 'Vidéo coupée'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={respondingInviteId === inv.id}
                          onClick={() => handleRespondInvitation(inv, 'accept')}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                        >
                          Accepter
                        </button>
                        <button
                          type="button"
                          disabled={respondingInviteId === inv.id}
                          onClick={() => handleRespondInvitation(inv, 'decline')}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          onClick={() => openSessionById(inv.liveId, 'viewer')}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white ml-auto"
                        >
                          Aperçu
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 1. En direct maintenant */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeLives.length > 0 && <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />}
                <h2 className="text-sm font-semibold tracking-tight">{t.live.liveNow}</h2>
              </div>
              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{activeLives.length}</span>
            </div>

            {activeLives.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#EAEAEA] dark:border-[#242424] p-6 text-center">
                <p className="text-xs text-[#8A8A8A]">{t.live.emptyLiveNow}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeLives.map((live) => (
                  <LiveCard key={live.id} live={live} onOpen={(item) => openSession(item)} />
                ))}
              </div>
            )}
          </section>

          {/* 2. Créateurs à découvrir */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.discoverCreators}</h2>
              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{discoverCreators.length}</span>
            </div>

            {discoverCreators.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#EAEAEA] dark:border-[#242424] p-6 text-center">
                <p className="text-xs text-[#8A8A8A]">{t.live.emptyCreators}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {discoverCreators.map((creator) => {
                  const fullName = `${creator.firstName} ${creator.lastName}`.trim();
                  return (
                    <div
                      key={creator.id}
                      className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0E0E0E] p-4 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (creator.activeLiveId) {
                            openSessionById(creator.activeLiveId);
                          } else {
                            setSelectedBlouIdUsername(creator.username);
                          }
                        }}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <Avatar
                          src={creator.avatarUrl}
                          name={fullName}
                          size="md"
                          isOnline={creator.isOnline}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-semibold truncate">{fullName}</p>
                            {creator.activeLiveId && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[9px] font-bold uppercase shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                                LIVE
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8A8A8A] font-mono-tabular truncate">
                            @{creator.username}
                          </p>
                          <p className="text-[11px] text-[#8A8A8A] mt-0.5">
                            <span className="font-mono-tabular">{creator.followerCount}</span> {t.live.followers}
                            {creator.liveCount > 0 ? ` · ${creator.liveCount} lives` : ''}
                          </p>
                        </div>
                      </button>

                      {creator.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => handleToggleFollowCreator(creator.id)}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                            creator.isFollowing
                              ? 'border border-[#EAEAEA] dark:border-[#242424] text-[#080808] dark:text-white'
                              : 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                          }`}
                        >
                          {creator.isFollowing ? (
                            <UserCheck className="w-3.5 h-3.5" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5" />
                          )}
                          <span>{creator.isFollowing ? t.live.following : t.live.follow}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Lives populaires */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.popularLives}</h2>
              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{popularLives.length}</span>
            </div>

            {popularLives.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#EAEAEA] dark:border-[#242424] p-6 text-center">
                <p className="text-xs text-[#8A8A8A]">{t.live.emptyPopular}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {popularLives.map((live) => (
                  <LiveCard key={live.id} live={live} onOpen={(item) => openSession(item)} />
                ))}
              </div>
            )}
          </section>

          {/* 4. Prochains directs */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.upcomingLives}</h2>
              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{scheduledLives.length}</span>
            </div>

            {scheduledLives.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#EAEAEA] dark:border-[#242424] p-6 text-center">
                <p className="text-xs text-[#8A8A8A]">{t.live.emptyUpcoming}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {scheduledLives.map((live) => (
                  <LiveCard
                    key={live.id}
                    live={live}
                    onOpen={(item) => openSession(item)}
                    rightAction={
                      live.creatorId !== user?.id ? (
                        <button
                          type="button"
                          onClick={() => handleToggleReminder(live.id)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                            live.schedule?.hasReminder
                              ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                              : 'border border-[#EAEAEA] dark:border-[#242424] text-[#080808] dark:text-white'
                          }`}
                        >
                          {live.schedule?.hasReminder ? (
                            <Bell className="w-3 h-3" />
                          ) : (
                            <BellOff className="w-3 h-3" />
                          )}
                          <span>{live.schedule?.hasReminder ? t.live.reminded : t.live.remindMe}</span>
                        </button>
                      ) : undefined
                    }
                  />
                ))}
              </div>
            )}
          </section>

          {/* 5. Mes directs & préparations (Creator's own sessions) */}
          {mySessions.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold tracking-tight">{t.live.myLives}</h2>
                <span className="text-xs font-mono-tabular text-[#8A8A8A]">{mySessions.length}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {mySessions.map((live) => (
                  <LiveCard
                    key={live.id}
                    live={live}
                    onOpen={(item) => openSession(item, 'studio')}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
