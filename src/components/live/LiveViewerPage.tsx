import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Eye,
  Flag,
  Lock,
  Radio,
  Send,
  Share2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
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

const REPORT_REASONS = [
  { value: 'spam', label: 'Spam ou contenu trompeur' },
  { value: 'harassment', label: 'Harcèlement ou intimidation' },
  { value: 'hate_speech', label: 'Discours haineux' },
  { value: 'violence', label: 'Violence ou contenu dangereux' },
  { value: 'inappropriate', label: 'Contenu inapproprié' },
  { value: 'other', label: 'Autre motif' },
];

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

  const [shareCopied, setShareCopied] = useState(false);
  const [showReportPage, setShowReportPage] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [respondingInvite, setRespondingInvite] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setSession(initialSession);
  }, [initialSession]);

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
      setFeedback(err?.message);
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
      setFeedback(err?.message);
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
    try {
      const res = await LiveCommentService.sendReaction(session.id, reaction);
      setSession((prev) => ({ ...prev, reactionCounts: res.counts }));
    } catch (err: any) {
      setFeedback(err?.message);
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
      await LiveService.reportLive(session.id, reason, reportDetails.trim() || undefined);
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

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808]">
      {/* Viewer Top Bar */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] px-4 md:px-6 py-2.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] inline-flex items-center gap-2 text-xs font-semibold hover:opacity-75"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t.live.title}</span>
        </button>

        <div className="flex items-center gap-2.5">
          {session.status === 'LIVE' ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase">
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              LIVE
            </span>
          ) : (
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8A8A8A]">
              {t.live.statuses[session.status]}
            </span>
          )}
          <span className="text-[#8A8A8A] text-xs">·</span>
          <span className="text-xs font-mono-tabular inline-flex items-center gap-1">
            <Eye className="w-3.5 h-3.5" />
            {session.viewerCount}
          </span>
        </div>
      </div>

      {feedback && (
        <div className="shrink-0 px-4 md:px-6 py-2 bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424] text-xs">
          {feedback}
        </div>
      )}

      {/* Split Layout: Video + Info | Realtime Comments + Reactions */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Video Area + Creator & Actions */}
        <div className="lg:col-span-7 xl:col-span-8 min-h-0 overflow-y-auto p-4 md:p-6 space-y-5 border-b lg:border-b-0 lg:border-r border-[#EAEAEA] dark:border-[#242424]">
          {/* Pending Guest Invitation Banner */}
          {pendingInvitation && pendingInvitation.status === 'pending' && (
            <div className="rounded-2xl border border-[#080808] dark:border-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAFAFA] dark:bg-[#121212]">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold">Vous êtes invité à rejoindre ce LIVE en tant que {pendingInvitation.role === 'cohost' ? 'co-hôte' : 'invité'}</p>
                <p className="text-[11px] text-[#8A8A8A]">
                  Permissions accordées : {pendingInvitation.canPublishAudio ? 'Audio' : 'Sans audio'} ·{' '}
                  {pendingInvitation.canPublishVideo ? 'Vidéo' : 'Sans vidéo'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={respondingInvite}
                  onClick={() => handleRespondInvitation('accept')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                >
                  Accepter et rejoindre
                </button>
                <button
                  type="button"
                  disabled={respondingInvite}
                  onClick={() => handleRespondInvitation('decline')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold"
                >
                  Refuser
                </button>
              </div>
            </div>
          )}

          {/* Video Viewport */}
          <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] bg-[#080808] text-white overflow-hidden">
            <div className="aspect-video relative flex flex-col items-center justify-center p-6 text-center">
              {session.coverUrl && session.status !== 'LIVE' && (
                <img
                  src={session.coverUrl}
                  alt={session.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover opacity-35"
                />
              )}

              <div className="relative z-10 space-y-3 max-w-md">
                <div className="flex justify-center">
                  <Avatar src={session.creator?.avatarUrl} name={creatorName} size="lg" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold">
                    {session.status === 'LIVE'
                      ? 'Direct en cours — Flux vidéo connecté à l’étape 2'
                      : session.status === 'PAUSED'
                      ? 'Le créateur a mis le LIVE en pause'
                      : session.status === 'SCHEDULED' && session.scheduledFor
                      ? `Programmé pour le ${formatLocalDate(session.scheduledFor, language)}`
                      : session.status === 'ENDED'
                      ? 'Ce LIVE est terminé'
                      : t.live.statuses[session.status]}
                  </p>
                  <p className="text-xs text-[#A3A3A3] leading-relaxed">
                    Les commentaires et réactions en temps réel restent disponibles pendant la session.
                  </p>
                </div>

                {activeStageParticipants.length > 1 && (
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] text-[#D4D4D4]">
                    <Users className="w-3.5 h-3.5" />
                    <span>{activeStageParticipants.length} intervenants sur scène</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Creator & Primary Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => session.creator?.username && setSelectedBlouIdUsername(session.creator.username)}
              className="flex items-center gap-3 text-left min-w-0"
            >
              <Avatar src={session.creator?.avatarUrl} name={creatorName} size="md" isOnline={session.creator?.isOnline} />
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{creatorName}</p>
                <p className="text-xs text-[#8A8A8A] truncate">
                  <span className="font-mono-tabular">@{session.creator?.username}</span> ·{' '}
                  <span className="font-mono-tabular">{session.creatorFollowerCount}</span> {t.live.followers}
                </p>
              </div>
            </button>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {session.creatorId !== user?.id && (
                <button
                  type="button"
                  onClick={handleFollowToggle}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    session.isFollowingCreator
                      ? 'border border-[#EAEAEA] dark:border-[#242424] text-[#080808] dark:text-white'
                      : 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                  }`}
                >
                  {session.isFollowingCreator ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>{session.isFollowingCreator ? t.live.following : t.live.follow}</span>
                </button>
              )}

              {session.status === 'SCHEDULED' && session.schedule && (
                <button
                  type="button"
                  onClick={handleReminderToggle}
                  className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {session.schedule.hasReminder ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                  <span>{session.schedule.hasReminder ? t.live.reminded : t.live.remindMe}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleShare}
                className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{shareCopied ? t.common.copied : t.live.share}</span>
              </button>

              <button
                type="button"
                disabled={reportSubmitted}
                onClick={() => setShowReportPage(true)}
                className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] hover:border-red-500 text-xs font-semibold text-[#8A8A8A] hover:text-red-600 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{reportSubmitted ? 'Signalé' : t.live.report}</span>
              </button>
            </div>
          </div>

          {/* Title, Category & Guests Info */}
          <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-4 space-y-2.5 bg-white dark:bg-[#0E0E0E]">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8A8A8A]">
              <span className="font-semibold text-[#080808] dark:text-white">
                {t.live.categories[session.category]}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                {session.visibility === 'private' && <Lock className="w-3 h-3" />}
                {session.visibility === 'public' ? t.live.visibilityPublic : t.live.visibilityPrivate}
              </span>
              <span>·</span>
              <span>{session.mode === 'guests' ? t.live.modeGuests : t.live.modeSolo}</span>
              {session.startedAt && (
                <>
                  <span>·</span>
                  <span>Démarré : {formatLocalDate(session.startedAt, language)}</span>
                </>
              )}
            </div>

            <h1 className="text-lg font-semibold leading-snug">{session.title}</h1>

            {session.description && (
              <p className="text-xs text-[#8A8A8A] leading-relaxed">{session.description}</p>
            )}

            {activeStageParticipants.length > 1 && (
              <div className="pt-2 border-t border-[#EAEAEA] dark:border-[#242424] flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[#8A8A8A] font-medium">Sur scène :</span>
                {activeStageParticipants.map((p) => (
                  <span key={p.userId} className="text-xs font-medium">
                    @{p.profile.username}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Realtime Comments & Reactions */}
        <div className="lg:col-span-5 xl:col-span-4 min-h-0 flex flex-col bg-white dark:bg-[#0B0B0B]">
          <div className="shrink-0 px-4 py-3 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
            <span className="text-xs font-semibold">Commentaires en direct</span>
            <span className="text-[11px] text-[#8A8A8A] font-mono-tabular">{comments.length}</span>
          </div>

          {pinnedComment && (
            <div className="shrink-0 px-4 py-2.5 bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424]">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A8A]">Message épinglé</p>
              <p className="text-xs font-medium truncate mt-0.5">{pinnedComment.content}</p>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
            {comments.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <Radio className="w-6 h-6 mx-auto text-[#8A8A8A]" />
                <p className="text-xs text-[#8A8A8A]">Aucun commentaire pour l’instant.</p>
              </div>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2.5">
                  <Avatar
                    src={c.author?.avatarUrl}
                    name={`${c.author?.firstName || ''} ${c.author?.lastName || ''}`.trim() || 'BLOU'}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold truncate">
                      {c.author?.firstName} {c.author?.lastName}{' '}
                      <span className="font-mono-tabular font-normal text-[11px] text-[#8A8A8A]">
                        @{c.author?.username}
                      </span>
                    </p>
                    <p className="text-xs text-[#080808] dark:text-[#E5E5E5] break-words">{c.content}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Reactions Bar + Comment Box */}
          <div className="shrink-0 border-t border-[#EAEAEA] dark:border-[#242424] p-3 space-y-2.5 pb-safe">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {LIVE_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  disabled={session.status !== 'LIVE'}
                  onClick={() => handleReaction(emoji)}
                  className="min-h-[36px] px-2.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white text-xs inline-flex items-center gap-1 disabled:opacity-40 shrink-0"
                >
                  <span>{emoji}</span>
                  {session.reactionCounts[emoji] ? (
                    <span className="font-mono-tabular text-[11px] text-[#8A8A8A]">
                      {session.reactionCounts[emoji]}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            <form onSubmit={handleSendComment} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={500}
                disabled={!canInteract}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={
                  canInteract
                    ? 'Ajouter un commentaire...'
                    : 'Les commentaires sont fermés sur ce LIVE'
                }
                className="flex-1 min-h-[42px] px-3 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={sendingComment || !commentText.trim() || !canInteract}
                className="min-w-[42px] min-h-[42px] rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
