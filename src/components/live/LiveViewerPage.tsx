import {
  Bell,
  BellOff,
  Check,
  Clock,
  Eye,
  Flag,
  Heart,
  Lock,
  Pin,
  Radio,
  Send,
  Share2,
  Star,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import { formatLocalDate } from '../../data/countries';
import {
  LIVE_REACTIONS,
  LiveCommentService,
  LiveParticipantService,
  LiveService,
} from '../../services/live';
import type { LiveComment, LiveInvitation, LiveReactionEmoji, LiveSession } from '../../types/blou';
import { Avatar } from '../Avatar';
import { OptionPickerPage } from '../OptionPickerPage';
import { LiveBadgeChip } from './LiveBadgeChip';

const REPORT_REASONS = [
  { value: 'spam', label: 'Spam ou contenu trompeur' },
  { value: 'harassment', label: 'Harcèlement ou intimidation' },
  { value: 'hate_speech', label: 'Discours haineux' },
  { value: 'violence', label: 'Violence ou contenu dangereux' },
  { value: 'inappropriate', label: 'Contenu inapproprié' },
  { value: 'other', label: 'Autre motif' },
];

const CHEER_TIERS: Array<{ points: 10 | 25 | 50 | 100; label: string }> = [
  { points: 10, label: '★ +10' },
  { points: 25, label: '✦ +25' },
  { points: 50, label: '◆ +50' },
  { points: 100, label: '♛ +100' },
];

function formatDuration(startedAt?: string | null): string {
  if (!startedAt) return '00:00:00';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

interface LiveViewerPageProps {
  initialSession: LiveSession;
  pendingInvitation?: LiveInvitation | null;
  onBack: () => void;
  onAcceptedAsGuest: (updatedSession: LiveSession) => void;
  onSessionUpdated: (updatedSession: LiveSession) => void;
}

export function LiveViewerPage({
  initialSession,
  pendingInvitation,
  onBack,
  onAcceptedAsGuest,
  onSessionUpdated,
}: LiveViewerPageProps) {
  const { user, t, language, sendWsEvent, wsSignalListeners, setSelectedBlouIdUsername } = useBlou();

  const [session, setSession] = useState<LiveSession>(initialSession);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const [coverError, setCoverError] = useState(false);
  const [elapsedText, setElapsedText] = useState(() => formatDuration(initialSession.startedAt));
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: string; symbol: string }>>([]);
  const [showReactionTray, setShowReactionTray] = useState(false);
  const [showCheerTray, setShowCheerTray] = useState(false);
  const [sendingCheer, setSendingCheer] = useState(false);

  const [shareCopied, setShareCopied] = useState(false);
  const [showReportPage, setShowReportPage] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [respondingInvite, setRespondingInvite] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const commentsScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSession(initialSession);
    setCoverError(false);
  }, [initialSession]);

  // Lock background scroll while immersive live viewer is mounted
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Auto-clear transient feedback toast
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Live duration timer
  useEffect(() => {
    setElapsedText(formatDuration(session.startedAt));
    if (session.status !== 'LIVE' || !session.startedAt) return;
    const timer = window.setInterval(() => {
      setElapsedText(formatDuration(session.startedAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.startedAt, session.status]);

  // Auto-scroll comments
  useEffect(() => {
    if (commentsScrollRef.current) {
      commentsScrollRef.current.scrollTop = commentsScrollRef.current.scrollHeight;
    }
  }, [comments.length]);

  const spawnFloatingSymbol = (symbol: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setFloatingReactions((prev) => [...prev.slice(-10), { id, symbol }]);
    window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2200);
  };

  // Initial load + viewer join/heartbeat/leave lifecycle
  useEffect(() => {
    let active = true;

    LiveService.getSession(session.id)
      .then((s) => {
        if (active) {
          setSession(s);
          onSessionUpdated(s);
        }
      })
      .catch(() => {});

    LiveCommentService.listComments(session.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {});

    LiveService.joinViewer(session.id)
      .then((viewerCount) => {
        if (active) setSession((prev) => ({ ...prev, viewerCount }));
      })
      .catch(() => {});

    const hbTimer = window.setInterval(() => {
      LiveService.heartbeatViewer(session.id)
        .then((viewerCount) => {
          if (active) setSession((prev) => ({ ...prev, viewerCount }));
        })
        .catch(() => {});
    }, 30_000);

    return () => {
      active = false;
      window.clearInterval(hbTimer);
      LiveService.leaveViewer(session.id).catch(() => {});
    };
  }, [session.id]);

  // WebSocket + Supabase Realtime subscription
  useEffect(() => {
    sendWsEvent('live:subscribe', { liveId: session.id });

    const onWsSignal = (event: string, payload: any) => {
      if (!payload) return;
      if (event === 'live:status' && payload.liveId === session.id) {
        setSession((prev) => ({
          ...prev,
          status: payload.status,
          startedAt: payload.startedAt ?? prev.startedAt,
          endedAt: payload.endedAt ?? prev.endedAt,
          viewerCount: payload.status === 'ENDED' || payload.status === 'CANCELLED' ? 0 : prev.viewerCount,
        }));
      } else if (event === 'live:viewers' && payload.liveId === session.id) {
        setSession((prev) => ({
          ...prev,
          viewerCount: payload.viewerCount,
          peakViewerCount: Math.max(prev.peakViewerCount, payload.viewerCount),
        }));
      } else if (event === 'live:participants' && payload.liveId === session.id) {
        setSession((prev) => ({ ...prev, participants: payload.participants }));
      } else if (event === 'live:comment' && payload.liveId === session.id) {
        setComments((prev) => (prev.some((c) => c.id === payload.id) ? prev : [...prev, payload]));
      } else if (event === 'live:comment:pinned' && payload.liveId === session.id) {
        setComments((prev) =>
          prev.map((c) => (c.id === payload.id ? payload : { ...c, isPinned: false }))
        );
      } else if (event === 'live:comment:deleted' && payload.liveId === session.id) {
        setComments((prev) => prev.filter((c) => c.id !== payload.commentId));
      } else if (event === 'live:reaction' && payload.liveId === session.id) {
        setSession((prev) => ({ ...prev, reactionCounts: payload.counts || prev.reactionCounts }));
        if (payload.reaction) {
          spawnFloatingSymbol(payload.reaction);
        }
      } else if (event === 'live:cheer' && payload.liveId === session.id) {
        setSession((prev) => ({
          ...prev,
          cheerTotal: payload.cheerTotal ?? prev.cheerTotal,
          creatorBadge: payload.creatorBadge ?? prev.creatorBadge,
        }));
        spawnFloatingSymbol(`★ +${payload.points || 10}`);
        if (payload.senderName) {
          setFeedback(`${payload.senderName} a envoyé ${payload.label || '★'} (+${payload.points} pts)`);
        }
      } else if (event === 'live:updated' && payload.id === session.id) {
        setSession(payload);
      }
    };

    wsSignalListeners.current.add(onWsSignal);

    const unsubscribeSupabase = LiveCommentService.subscribeSupabaseRealtime(session.id, {
      onCommentRow: () => {
        LiveCommentService.listComments(session.id)
          .then((list) => setComments(list))
          .catch(() => {});
      },
      onParticipantsChange: () => {
        LiveService.getSession(session.id)
          .then((s) => setSession(s))
          .catch(() => {});
      },
    });

    return () => {
      sendWsEvent('live:unsubscribe', { liveId: session.id });
      wsSignalListeners.current.delete(onWsSignal);
      unsubscribeSupabase();
    };
  }, [session.id, sendWsEvent, wsSignalListeners]);

  const handleFollowToggle = async () => {
    try {
      const res = await LiveService.toggleFollowCreator(session.creatorId);
      const updated = {
        ...session,
        isFollowingCreator: res.isFollowing,
        creatorFollowerCount: res.followerCount,
      };
      setSession(updated);
      onSessionUpdated(updated);
    } catch (err: any) {
      setFeedback(err?.message || 'Action impossible.');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?live=${encodeURIComponent(session.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: session.title,
          text: `${session.creator?.firstName || ''} ${session.creator?.lastName || ''} sur BLOU LIVE`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      setFeedback('Lien du LIVE copié.');
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleReminderToggle = async () => {
    try {
      const res = await LiveService.toggleScheduleReminder(session.id);
      if (session.schedule) {
        const updated: LiveSession = {
          ...session,
          schedule: {
            ...session.schedule,
            hasReminder: res.hasReminder,
            reminderCount: res.reminderCount,
          },
        };
        setSession(updated);
        onSessionUpdated(updated);
      }
    } catch (err: any) {
      setFeedback(err?.message || 'Action impossible.');
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = commentText.trim();
    if (!content || sendingComment) return;
    setSendingComment(true);
    setFeedback(null);
    try {
      const created = await LiveCommentService.sendComment(session.id, content);
      setComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
      setCommentText('');
    } catch (err: any) {
      setFeedback(err?.message || 'Commentaire impossible.');
    } finally {
      setSendingComment(false);
    }
  };

  const handleReaction = async (reaction: LiveReactionEmoji) => {
    setShowReactionTray(false);
    spawnFloatingSymbol(reaction);
    try {
      const res = await LiveCommentService.sendReaction(session.id, reaction);
      setSession((prev) => ({ ...prev, reactionCounts: res.counts }));
    } catch (err: any) {
      setFeedback(err?.message || 'Réaction indisponible.');
    }
  };

  const handleSendCheer = async (points: 10 | 25 | 50 | 100) => {
    if (sendingCheer) return;
    setSendingCheer(true);
    setShowCheerTray(false);
    try {
      const res = await LiveService.sendCheer(session.id, points, '★');
      setSession((prev) => ({
        ...prev,
        cheerTotal: res.cheerTotal,
        creatorBadge: res.creatorBadge,
      }));
      spawnFloatingSymbol(`★ +${points}`);
      setFeedback(`Vous avez envoyé ★ +${points} points !`);
    } catch (err: any) {
      setFeedback(err?.message || 'Action impossible.');
    } finally {
      setSendingCheer(false);
    }
  };

  const handleRespondInvitation = async (action: 'accept' | 'decline') => {
    if (!pendingInvitation) return;
    setRespondingInvite(true);
    try {
      const res = await LiveParticipantService.respondToInvitation(pendingInvitation.id, action);
      if (action === 'accept') {
        onAcceptedAsGuest(res.live);
      } else {
        setSession(res.live);
        onSessionUpdated(res.live);
      }
    } catch (err: any) {
      setFeedback(err?.message);
    } finally {
      setRespondingInvite(false);
    }
  };

  const handleReportSubmit = async (reason: string) => {
    setReportReason(reason);
    setSubmittingReport(true);
    try {
      await LiveService.reportLive(session.id, reason);
      setReportSubmitted(true);
      setShowReportPage(false);
      setFeedback('Signalement enregistré. Merci pour votre vigilance.');
    } catch (err: any) {
      setFeedback(err?.message || 'Impossible d’envoyer le signalement.');
    } finally {
      setSubmittingReport(false);
    }
  };

  if (showReportPage) {
    return (
      <OptionPickerPage
        title="Signaler ce LIVE"
        subtitle="Sélectionnez le motif du signalement"
        selectedValue={reportReason}
        saving={submittingReport}
        options={REPORT_REASONS}
        onSelect={handleReportSubmit}
        onBack={() => setShowReportPage(false)}
      />
    );
  }

  const creatorName = session.creator
    ? `${session.creator.firstName} ${session.creator.lastName}`.trim()
    : 'Créateur BLOU';
  const activeStageParticipants = session.participants.filter((p) => p.status === 'joined');
  const pinnedComment = comments.find((c) => c.isPinned);
  const canInteract = session.status === 'LIVE' || session.status === 'PAUSED';
  const totalReactions = Object.values(session.reactionCounts || {}).reduce((acc, n) => acc + n, 0);
  const activeViewers = session.activeViewers || [];

  return (
    <div className="fixed inset-0 z-50 h-dvh w-screen bg-[#080808] text-white overflow-hidden select-none">
      {/* FULL-BLEED LIVE STAGE */}
      <div className="absolute inset-0 w-full h-full bg-[#080808]">
        {session.coverUrl && !coverError ? (
          <img
            src={session.coverUrl}
            alt={session.title}
            referrerPolicy="no-referrer"
            onError={() => setCoverError(true)}
            className="w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-b from-[#1A1A1A] via-[#0F0F0F] to-[#080808]" />
        )}

        <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pb-28">
          <div className="relative mb-3">
            <Avatar src={session.creator?.avatarUrl} name={creatorName} size="xl" isOnline={session.status === 'LIVE'} />
          </div>
          <h1 className="text-base sm:text-lg font-semibold max-w-md leading-snug">{session.title}</h1>
          <p className="mt-1.5 text-xs text-white/75 max-w-sm">
            {session.status === 'LIVE'
              ? `${t.live.categories[session.category]} · Diffusion en cours`
              : session.status === 'PAUSED'
              ? 'Le créateur a mis le LIVE en pause'
              : session.status === 'SCHEDULED' && session.scheduledFor
              ? `Programmé pour le ${formatLocalDate(session.scheduledFor, language)}`
              : session.status === 'ENDED'
              ? 'Ce LIVE est terminé'
              : t.live.statuses[session.status]}
          </p>
          {session.description && (
            <p className="mt-1 text-[11px] text-white/60 max-w-sm line-clamp-2">{session.description}</p>
          )}
          {activeStageParticipants.length > 1 && (
            <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 border border-white/15 text-[11px] text-white/85">
              <Users className="w-3.5 h-3.5" />
              <span>{activeStageParticipants.length} intervenants sur scène</span>
            </div>
          )}
        </div>
      </div>

      {/* SCRIMS FOR OVERLAY LEGIBILITY */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/85 via-black/40 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black/95 via-black/55 to-transparent z-10" />

      {/* TOP OVERLAY HEADER: Creator Pill + Star Badge + Duration + Follow + Active Viewers Strip + Close */}
      <header className="absolute inset-x-0 top-0 z-20 pt-safe">
        <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 pt-3 pb-2 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Creator & Badge Pill */}
            <div className="flex items-center gap-2 bg-black/50 backdrop-blur-md border border-white/15 rounded-full py-1 pl-1 pr-2.5 min-w-0">
              <button
                type="button"
                onClick={() => session.creator?.username && setSelectedBlouIdUsername(session.creator.username)}
                className="flex items-center gap-2 min-w-0 text-left"
              >
                <Avatar src={session.creator?.avatarUrl} name={creatorName} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold truncate max-w-[110px] sm:max-w-[160px]">{creatorName}</p>
                    <LiveBadgeChip badge={session.creatorBadge} variant="overlay" showPoints />
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-white/75 font-mono-tabular leading-tight">
                    <Clock className="w-2.5 h-2.5" />
                    <span>{elapsedText}</span>
                    {typeof session.cheerTotal === 'number' && session.cheerTotal > 0 && (
                      <>
                        <span>·</span>
                        <span>★ {session.cheerTotal}</span>
                      </>
                    )}
                  </div>
                </div>
              </button>

              {session.creatorId !== user?.id && (
                <button
                  type="button"
                  onClick={handleFollowToggle}
                  aria-label={session.isFollowingCreator ? t.live.following : t.live.follow}
                  className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 transition-colors shrink-0 ${
                    session.isFollowingCreator
                      ? 'bg-white/15 text-white border border-white/20'
                      : 'bg-white text-[#080808]'
                  }`}
                >
                  {session.isFollowingCreator ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                  <span className="hidden sm:inline">{session.isFollowingCreator ? t.live.following : t.live.follow}</span>
                </button>
              )}
            </div>

            {/* LIVE & Viewer Count Pill */}
            <div className="inline-flex items-center gap-2 bg-black/50 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 shrink-0">
              {session.status === 'LIVE' ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wider uppercase text-white">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  LIVE
                </span>
              ) : (
                <span className="text-[10px] font-semibold uppercase tracking-wide text-white/90">
                  {t.live.statuses[session.status]}
                </span>
              )}
              {session.visibility === 'private' && <Lock className="w-3 h-3 text-white/75" />}
              <span className="text-white/40 text-xs">·</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular">
                <Eye className="w-3.5 h-3.5" />
                {session.viewerCount}
              </span>
            </div>
          </div>

          {/* Right: Active Viewers Avatars Strip + Report + Close */}
          <div className="flex items-center gap-2 shrink-0">
            {activeViewers.length > 0 && (
              <div className="hidden sm:flex items-center -space-x-2 pr-1">
                {activeViewers.slice(0, 4).map((v) => (
                  <div key={v.id} className="ring-2 ring-[#080808] rounded-full">
                    <Avatar src={v.avatarUrl} name={`${v.firstName} ${v.lastName}`.trim() || 'BLOU'} size="xs" />
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={reportSubmitted}
              onClick={() => setShowReportPage(true)}
              aria-label={t.live.report}
              className="min-w-[40px] min-h-[40px] rounded-full bg-black/50 backdrop-blur-md border border-white/15 hover:bg-black/75 flex items-center justify-center disabled:opacity-45"
            >
              <Flag className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onBack}
              aria-label={t.common.close}
              className="min-w-[40px] min-h-[40px] rounded-full bg-black/50 backdrop-blur-md border border-white/15 hover:bg-black/75 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Pending Guest Invitation Floating Banner */}
        {pendingInvitation && pendingInvitation.status === 'pending' && (
          <div className="max-w-lg mx-auto px-3 mt-1">
            <div className="rounded-2xl bg-black/75 backdrop-blur-md border border-white/25 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold">
                  Invitation à rejoindre la scène ({pendingInvitation.role === 'cohost' ? 'Co-hôte' : 'Invité'})
                </p>
                <p className="text-[11px] text-white/70">
                  {pendingInvitation.canPublishAudio ? 'Audio actif' : 'Sans audio'} ·{' '}
                  {pendingInvitation.canPublishVideo ? 'Vidéo active' : 'Sans vidéo'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={respondingInvite}
                  onClick={() => handleRespondInvitation('accept')}
                  className="min-h-[36px] px-3 rounded-lg bg-white text-[#080808] text-xs font-semibold"
                >
                  Rejoindre
                </button>
                <button
                  type="button"
                  disabled={respondingInvite}
                  onClick={() => handleRespondInvitation('decline')}
                  className="min-h-[36px] px-3 rounded-lg border border-white/25 text-xs font-semibold"
                >
                  Refuser
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Transient Toast */}
        {feedback && (
          <div className="mx-auto mt-1.5 max-w-xs px-3.5 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-center text-[11px] font-medium text-white">
            {feedback}
          </div>
        )}
      </header>

      {/* RISING FLOATING REACTIONS STREAM */}
      <div className="pointer-events-none fixed right-5 sm:right-8 bottom-24 z-20 flex flex-col items-end gap-1">
        {floatingReactions.map((item) => (
          <span
            key={item.id}
            className="blou-reaction-float inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-sm border border-white/20 text-sm font-semibold text-white"
          >
            {item.symbol}
          </span>
        ))}
      </div>

      {/* BOTTOM OVERLAY: SHARE PILL + FLOATING COMMENTS WITH BADGES + INPUT BAR */}
      <footer className="absolute inset-x-0 bottom-0 z-20 pb-safe">
        <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 pb-3 space-y-2.5">
          {/* Quick Share with Friend / Reminder CTA */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="min-h-[34px] px-3.5 py-1.5 rounded-full bg-white text-[#080808] text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg hover:opacity-90 transition-opacity"
            >
              {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{shareCopied ? t.common.copied : t.live.shareWithFriend}</span>
            </button>

            {session.status === 'SCHEDULED' && session.schedule && (
              <button
                type="button"
                onClick={handleReminderToggle}
                className="min-h-[34px] px-3.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
              >
                {session.schedule.hasReminder ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                <span>{session.schedule.hasReminder ? t.live.reminded : t.live.remindMe}</span>
              </button>
            )}
          </div>

          {/* Pinned & Floating Comments Feed with Author Level Badges */}
          <div className="max-w-md pr-12 space-y-1.5">
            {pinnedComment && (
              <div className="bg-black/65 backdrop-blur-md border border-white/20 rounded-xl px-3 py-1.5 flex items-center gap-2">
                <Pin className="w-3 h-3 shrink-0 text-white/80" />
                <p className="text-xs truncate">
                  <span className="font-semibold">
                    {pinnedComment.author?.firstName || pinnedComment.author?.username} :{' '}
                  </span>
                  {pinnedComment.content}
                </p>
              </div>
            )}

            <div
              ref={commentsScrollRef}
              className="max-h-[26vh] sm:max-h-[30vh] overflow-y-auto space-y-1.5 pr-1"
            >
              {comments.length === 0 ? (
                <p className="text-[11px] text-white/60 px-1 inline-flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  <span>Soyez le premier à commenter en direct…</span>
                </p>
              ) : (
                comments.map((c) => {
                  const authorLabel = c.author?.firstName || c.author?.username || 'BLOU';
                  return (
                    <div
                      key={c.id}
                      className="inline-flex items-start gap-2 max-w-full bg-black/45 backdrop-blur-sm border border-white/10 rounded-xl px-2.5 py-1.5"
                    >
                      <Avatar
                        src={c.author?.avatarUrl}
                        name={`${c.author?.firstName || ''} ${c.author?.lastName || ''}`.trim() || 'BLOU'}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 leading-snug">
                          <LiveBadgeChip badge={c.authorBadge} variant="overlay" showVerified={false} />
                          <span className="text-xs font-semibold text-white/95">{authorLabel}</span>
                          <span className="text-xs text-white/90 break-words">{c.content}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Reaction Picker Popover */}
          {showReactionTray && (
            <div className="flex items-center justify-end">
              <div className="inline-flex items-center gap-1.5 bg-black/80 backdrop-blur-md border border-white/20 rounded-full px-2.5 py-1.5">
                {LIVE_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={session.status !== 'LIVE'}
                    onClick={() => handleReaction(emoji)}
                    className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-base transition-transform active:scale-110 disabled:opacity-40"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Cheer / Star Gift Popover */}
          {showCheerTray && (
            <div className="flex items-center justify-end">
              <div className="inline-flex items-center gap-1.5 bg-black/85 backdrop-blur-md border border-white/20 rounded-full px-2.5 py-1.5">
                {CHEER_TIERS.map((tier) => (
                  <button
                    key={tier.points}
                    type="button"
                    disabled={session.status !== 'LIVE' || sendingCheer}
                    onClick={() => handleSendCheer(tier.points)}
                    className="min-h-[34px] px-3 rounded-full bg-white text-[#080808] hover:opacity-90 text-[11px] font-mono-tabular font-bold disabled:opacity-40"
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Bottom Interactive Action Bar */}
          <div className="flex items-center gap-2">
            <form onSubmit={handleSendComment} className="flex-1 min-w-0 flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  maxLength={500}
                  disabled={!canInteract}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={canInteract ? 'Écrire un commentaire…' : 'Commentaires fermés'}
                  className="w-full min-h-[44px] pl-4 pr-11 py-2 text-xs rounded-full bg-black/50 backdrop-blur-md border border-white/20 text-white placeholder:text-white/65 outline-none focus:border-white disabled:opacity-50"
                />
                {commentText.trim() && (
                  <button
                    type="submit"
                    disabled={sendingComment || !canInteract}
                    aria-label="Envoyer"
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white text-[#080808] flex items-center justify-center disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </form>

            {/* Star Cheer Button */}
            <button
              type="button"
              disabled={session.status !== 'LIVE'}
              onClick={() => {
                setShowCheerTray((v) => !v);
                setShowReactionTray(false);
              }}
              aria-label={t.live.cheerLabel}
              className="min-w-[44px] min-h-[44px] rounded-full bg-white text-[#080808] hover:opacity-90 flex items-center justify-center disabled:opacity-40 shrink-0"
            >
              <Star className="w-4 h-4 fill-current" />
            </button>

            {/* Reactions Tray Button */}
            <button
              type="button"
              disabled={session.status !== 'LIVE'}
              onClick={() => {
                setShowReactionTray((v) => !v);
                setShowCheerTray(false);
              }}
              aria-label="Réactions"
              className="relative min-w-[44px] min-h-[44px] rounded-full bg-black/50 backdrop-blur-md border border-white/20 hover:bg-black/75 flex items-center justify-center disabled:opacity-45 shrink-0"
            >
              <Heart className="w-4 h-4" />
              {totalReactions > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#080808] text-[9px] font-mono-tabular font-bold flex items-center justify-center">
                  {totalReactions > 99 ? '99+' : totalReactions}
                </span>
              )}
            </button>

            {/* Share Icon Button */}
            <button
              type="button"
              onClick={handleShare}
              aria-label={t.live.share}
              className="min-w-[44px] min-h-[44px] rounded-full bg-black/50 backdrop-blur-md border border-white/20 hover:bg-black/75 flex items-center justify-center shrink-0"
            >
              {shareCopied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
