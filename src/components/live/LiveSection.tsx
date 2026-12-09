import {
  Bell,
  BellOff,
  Camera,
  Heart,
  Plus,
  Radio,
  Search,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import {
  INITIAL_LIVE_STATE,
  LiveParticipantService,
  LiveService,
  liveWorkspaceReducer,
} from '../../services/live';
import type { LiveCategory, LiveInvitation, LiveSession, LiveStory } from '../../types/blou';
import { Avatar } from '../Avatar';
import { LiveBadgeChip } from './LiveBadgeChip';
import { LiveBroadcastStudio } from './LiveBroadcastStudio';
import { LiveCard } from './LiveCard';
import { LivePreparePage } from './LivePreparePage';
import { LiveViewerPage } from './LiveViewerPage';
import { StoryComposerModal, StoryViewerModal } from './StoryModal';

const LIVE_CATEGORY_KEYS: LiveCategory[] = [
  'general',
  'technology',
  'entertainment',
  'culture',
  'entrepreneurship',
  'education',
  'business',
  'wellness',
  'gaming',
  'news',
];

function StoryFeaturedCard({
  story,
  onOpen,
}: {
  story: LiveStory;
  onOpen: () => void;
}) {
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [story.mediaUrl]);

  const authorName = story.author
    ? `${story.author.firstName} ${story.author.lastName}`.trim()
    : 'BLOU';

  const bgTextClass =
    story.bgStyle === 'light'
      ? 'bg-[#F5F5F5] text-[#080808]'
      : story.bgStyle === 'slate'
      ? 'bg-gradient-to-br from-[#282828] to-[#111111] text-white'
      : 'bg-[#080808] text-white';

  return (
    <article
      onClick={onOpen}
      className="group cursor-pointer relative aspect-[3/4] w-[144px] sm:w-[164px] shrink-0 rounded-2xl overflow-hidden border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-[#101010] transition-colors"
    >
      {story.mediaType === 'image' && story.mediaUrl && !imgErr ? (
        <img
          src={story.mediaUrl}
          alt={story.caption || authorName}
          onError={() => setImgErr(true)}
          className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
      ) : story.mediaType === 'video' && story.mediaUrl && !imgErr ? (
        <video
          src={story.mediaUrl}
          muted
          playsInline
          preload="metadata"
          onError={() => setImgErr(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className={`absolute inset-0 p-3.5 flex items-center justify-center text-center ${bgTextClass}`}>
          <p className="text-xs font-semibold line-clamp-5 leading-snug">{story.caption || authorName}</p>
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/35" />

      <div className="relative z-10 h-full p-2.5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-1">
          {story.activeLiveId ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-[#080808] text-[9px] font-bold uppercase tracking-wider">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
              LIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-mono-tabular">
              <Heart className="w-2.5 h-2.5" />
              {story.likesCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          <Avatar src={story.author?.avatarUrl} name={authorName} size="xs" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <p className="text-[11px] font-semibold text-white truncate">{authorName}</p>
              <LiveBadgeChip badge={story.authorBadge} variant="overlay" showVerified={false} />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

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
  const [view, setView] = useState<'home' | 'prepare' | 'studio' | 'viewer'>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LiveCategory>('all');
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);

  const [showStoryComposer, setShowStoryComposer] = useState(false);
  const [storyViewerIndex, setStoryViewerIndex] = useState<number | null>(null);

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

  const stories = state.overview.stories || [];

  // Group stories by creator for clean circular ring bar, keeping real indices into `stories`
  const storyRings = useMemo(() => {
    const seenUsers = new Set<string>();
    const rings: Array<{
      userId: string;
      name: string;
      avatarUrl?: string | null;
      firstStoryIndex: number;
      hasUnviewed: boolean;
      activeLiveId?: string | null;
      badge?: LiveStory['authorBadge'];
    }> = [];

    stories.forEach((s, idx) => {
      if (seenUsers.has(s.userId)) return;
      seenUsers.add(s.userId);
      const userStories = stories.filter((item) => item.userId === s.userId);
      const authorName = s.author
        ? `${s.author.firstName} ${s.author.lastName}`.trim()
        : 'BLOU';
      rings.push({
        userId: s.userId,
        name: s.author?.firstName || authorName,
        avatarUrl: s.author?.avatarUrl,
        firstStoryIndex: idx,
        hasUnviewed: userStories.some((item) => !item.isViewed),
        activeLiveId: s.activeLiveId,
        badge: s.authorBadge,
      });
    });

    return rings;
  }, [stories]);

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

  const {
    activeLives,
    popularLives,
    scheduledLives,
    discoverCreators,
    mySessions,
    myInvitations,
    myBadge,
  } = state.overview;

  const myStoryRing = storyRings.find((r) => r.userId === user?.id);
  const otherStoryRings = storyRings.filter((r) => r.userId !== user?.id);
  const myFullName = `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'BLOU';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808] overflow-hidden">
      {/* Header BLOU LIVE: Greeting, User Badge, Stories & Go Live CTAs, Search, Categories */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] px-4 md:px-8 pt-4 pb-3 space-y-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#8A8A8A] truncate">
              {t.live.welcomePrefix} {user?.firstName || 'BLOU'}
            </p>
            <div className="flex items-center gap-2 mt-0.5">
              <h1 className="text-xl font-semibold tracking-tight truncate">{t.live.title}</h1>
              <LiveBadgeChip badge={myBadge} showPoints />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowStoryComposer(true)}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-white dark:bg-[#101010] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Camera className="w-4 h-4" />
              <span className="hidden sm:inline">{t.live.addStory}</span>
              <Plus className="w-3.5 h-3.5 sm:hidden" />
            </button>

            <button
              type="button"
              onClick={() => setView('prepare')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
            >
              <Radio className="w-4 h-4" />
              <span>{t.live.startLive}</span>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="max-w-6xl mx-auto relative">
          <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.live.searchPlaceholder}
            className="w-full min-h-[42px] pl-10 pr-9 py-2 text-sm rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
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

        {/* Interactive Horizontal Category Chips */}
        <div className="max-w-6xl mx-auto flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
              categoryFilter === 'all'
                ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                : 'bg-[#F5F5F5] dark:bg-[#141414] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white'
            }`}
          >
            {t.live.allCategories}
          </button>

          {LIVE_CATEGORY_KEYS.map((cat) => {
            const selected = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  selected
                    ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                    : 'bg-[#F5F5F5] dark:bg-[#141414] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white'
                }`}
              >
                {t.live.categories[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-5">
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

          {/* 1. Stories & En direct (Horizontal Avatar Ring Row) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.storiesTitle}</h2>
              <button
                type="button"
                onClick={() => setShowStoryComposer(true)}
                className="text-xs font-semibold text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.live.addStory}</span>
              </button>
            </div>

            <div className="flex items-start gap-4 overflow-x-auto pb-1">
              {/* Current User's Story Ring */}
              <div className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (myStoryRing) {
                        setStoryViewerIndex(myStoryRing.firstStoryIndex);
                      } else {
                        setShowStoryComposer(true);
                      }
                    }}
                    className={`p-0.5 rounded-full border-2 transition-colors ${
                      myStoryRing
                        ? 'border-[#080808] dark:border-white'
                        : 'border-dashed border-[#D4D4D4] dark:border-[#333333]'
                    }`}
                  >
                    <Avatar src={user?.avatarUrl} name={myFullName} size="md" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStoryComposer(true)}
                    aria-label="Publier une story"
                    className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] border-2 border-white dark:border-[#080808] flex items-center justify-center"
                  >
                    <Plus className="w-3 h-3 stroke-[2.5]" />
                  </button>
                </div>
                <span className="text-[11px] font-medium truncate w-full text-center">
                  {t.live.myStory}
                </span>
              </div>

              {/* Active Live Creators without a story (so they also appear in the ring strip) */}
              {activeLives
                .filter((live) => !storyRings.some((r) => r.userId === live.creatorId))
                .map((live) => {
                  const name = live.creator?.firstName || 'LIVE';
                  return (
                    <button
                      key={`live-ring-${live.id}`}
                      type="button"
                      onClick={() => openSession(live)}
                      className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group"
                    >
                      <div className="relative p-0.5 rounded-full border-2 border-[#080808] dark:border-white">
                        <Avatar
                          src={live.creator?.avatarUrl}
                          name={`${live.creator?.firstName || ''} ${live.creator?.lastName || ''}`.trim() || 'BLOU'}
                          size="md"
                        />
                        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] border border-white dark:border-[#080808] text-[8px] font-bold uppercase tracking-wider inline-flex items-center gap-0.5">
                          <span className="w-1 h-1 rounded-full bg-red-600 animate-pulse" />
                          LIVE
                        </span>
                      </div>
                      <span className="text-[11px] font-medium truncate w-full text-center mt-0.5">
                        {name}
                      </span>
                    </button>
                  );
                })}

              {/* Other Creators' Active Stories */}
              {otherStoryRings.map((ring) => (
                <button
                  key={ring.userId}
                  type="button"
                  onClick={() => {
                    if (ring.activeLiveId) {
                      openSessionById(ring.activeLiveId);
                    } else {
                      setStoryViewerIndex(ring.firstStoryIndex);
                    }
                  }}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group"
                >
                  <div
                    className={`relative p-0.5 rounded-full border-2 ${
                      ring.hasUnviewed || ring.activeLiveId
                        ? 'border-[#080808] dark:border-white'
                        : 'border-[#D4D4D4] dark:border-[#333333]'
                    }`}
                  >
                    <Avatar src={ring.avatarUrl} name={ring.name} size="md" />
                    {ring.activeLiveId && (
                      <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[8px] font-bold uppercase tracking-wider inline-flex items-center gap-0.5">
                        <span className="w-1 h-1 rounded-full bg-red-600 animate-pulse" />
                        LIVE
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium truncate w-full text-center">
                    {ring.name}
                  </span>
                </button>
              ))}
            </div>

            {stories.length === 0 && activeLives.length === 0 && (
              <p className="text-[11px] text-[#8A8A8A]">{t.live.emptyStories}</p>
            )}
          </section>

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

          {/* 2. À la une (Featured Stories & Portrait Live Previews) */}
          {(stories.length > 0 || activeLives.length > 0) && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold tracking-tight">{t.live.whatsNew}</h2>
                <span className="text-xs font-mono-tabular text-[#8A8A8A]">
                  {stories.length + activeLives.length}
                </span>
              </div>

              <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
                {activeLives.map((live) => (
                  <LiveCard
                    key={`feat-live-${live.id}`}
                    live={live}
                    variant="portrait"
                    onOpen={(item) => openSession(item)}
                  />
                ))}
                {stories.map((story, idx) => (
                  <StoryFeaturedCard
                    key={`feat-story-${story.id}`}
                    story={story}
                    onOpen={() => setStoryViewerIndex(idx)}
                  />
                ))}
              </div>
            </section>
          )}

          {/* 3. Chaînes en direct (Active Lives Grid) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {activeLives.length > 0 && <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />}
                <h2 className="text-sm font-semibold tracking-tight">{t.live.liveChannels}</h2>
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

          {/* 4. Créateurs populaires & Badges */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.popularCreators}</h2>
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
                            <LiveBadgeChip badge={creator.badge} />
                            {creator.activeLiveId && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[9px] font-bold uppercase shrink-0">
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

          {/* 5. Événements & Prochains directs */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight">{t.live.eventsTitle}</h2>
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

          {/* 6. Lives populaires */}
          {popularLives.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold tracking-tight">{t.live.popularLives}</h2>
                <span className="text-xs font-mono-tabular text-[#8A8A8A]">{popularLives.length}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {popularLives.map((live) => (
                  <LiveCard key={live.id} live={live} onOpen={(item) => openSession(item)} />
                ))}
              </div>
            </section>
          )}

          {/* 7. Mes directs & préparations */}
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

      {showStoryComposer && (
        <StoryComposerModal
          onClose={() => setShowStoryComposer(false)}
          onCreated={() => {
            setShowStoryComposer(false);
            loadOverview(searchQuery, categoryFilter);
          }}
        />
      )}

      {storyViewerIndex !== null && stories.length > 0 && (
        <StoryViewerModal
          stories={stories}
          initialIndex={storyViewerIndex}
          onClose={() => setStoryViewerIndex(null)}
          onStoryUpdated={(updated) => {
            dispatch({
              type: 'SET_OVERVIEW',
              overview: {
                ...state.overview,
                stories: stories.map((s) => (s.id === updated.id ? updated : s)),
              },
            });
          }}
          onStoryDeleted={(storyId) => {
            dispatch({
              type: 'SET_OVERVIEW',
              overview: {
                ...state.overview,
                stories: stories.filter((s) => s.id !== storyId),
              },
            });
          }}
          onOpenLive={(liveId) => {
            setStoryViewerIndex(null);
            openSessionById(liveId);
          }}
        />
      )}
    </div>
  );
}
