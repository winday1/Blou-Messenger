import {
  Camera,
  CameraOff,
  Check,
  Clock,
  Eye,
  Globe,
  Heart,
  Lock,
  Mic,
  MicOff,
  Pause,
  Pin,
  Play,
  Radio,
  Search,
  Send,
  Settings,
  Share2,
  SlidersHorizontal,
  Square,
  SwitchCamera,
  Trash2,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import { apiFetch } from '../../services/api';
import {
  canTransitionLiveStatus,
  createStreamingProvider,
  LIVE_REACTIONS,
  LiveCommentService,
  LiveParticipantService,
  LiveService,
  type StreamJoinTokenPayload,
} from '../../services/live';
import type { LiveComment, LiveReactionEmoji, LiveSession, LiveStatus, UserProfile } from '../../types/blou';
import { Avatar } from '../Avatar';
import { LiveBadgeChip } from './LiveBadgeChip';

function formatStudioDuration(startedAt?: string | null): string {
  if (!startedAt) return '00:00:00';
  const sec = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

interface LiveBroadcastStudioProps {
  initialSession: LiveSession;
  onBack: () => void;
  onSessionChange: (session: LiveSession) => void;
}

export function LiveBroadcastStudio({
  initialSession,
  onBack,
  onSessionChange,
}: LiveBroadcastStudioProps) {
  const { user, t, sendWsEvent, wsSignalListeners } = useBlou();
  const provider = useMemo(() => createStreamingProvider(), []);

  const [session, setSession] = useState<LiveSession>(initialSession);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);

  const [tokenInfo, setTokenInfo] = useState<StreamJoinTokenPayload | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [videoDeviceIds, setVideoDeviceIds] = useState<string[]>([]);
  const [activeDeviceIndex, setActiveDeviceIndex] = useState(0);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [activeSheet, setActiveSheet] = useState<'none' | 'guests' | 'settings' | 'closeConfirm'>('none');
  const [showReactionTray, setShowReactionTray] = useState(false);

  // Settings form state inside settings drawer
  const [editTitle, setEditTitle] = useState(initialSession.title);
  const [savingSettings, setSavingSettings] = useState(false);

  // Guests invite state
  const [inviteQuery, setInviteQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UserProfile[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [inviteRole, setInviteRole] = useState<'guest' | 'cohost'>('guest');
  const [inviteAudio, setInviteAudio] = useState(true);
  const [inviteVideo, setInviteVideo] = useState(true);
  const [invitingUserId, setInvitingUserId] = useState<string | null>(null);

  const [busyStatus, setBusyStatus] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [elapsedText, setElapsedText] = useState(() => formatStudioDuration(initialSession.startedAt));
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: string; symbol: string }>>([]);
  const commentsScrollRef = useRef<HTMLDivElement | null>(null);

  const isCreator = user?.id === session.creatorId;
  const myParticipant = session.participants.find((p) => p.userId === user?.id);
  const isHostOrCohost = isCreator || (myParticipant?.role === 'cohost' && myParticipant.status === 'joined');
  const canPublishAudio = isCreator || Boolean(myParticipant?.canPublishAudio);
  const canPublishVideo = isCreator || Boolean(myParticipant?.canPublishVideo);
  const myMuted = myParticipant ? myParticipant.isMuted : !session.micEnabled;
  const myCamOff = myParticipant ? myParticipant.isCameraOff : !session.cameraEnabled;

  // Keep session synced when parent updates
  useEffect(() => {
    setSession(initialSession);
    setEditTitle(initialSession.title);
  }, [initialSession]);

  useEffect(() => {
    setElapsedText(formatStudioDuration(session.startedAt));
    if (session.status !== 'LIVE' || !session.startedAt) return;
    const timer = window.setInterval(() => {
      setElapsedText(formatStudioDuration(session.startedAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.startedAt, session.status]);

  const spawnFloatingSymbol = (symbol: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setFloatingReactions((prev) => [...prev.slice(-10), { id, symbol }]);
    window.setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2200);
  };

  // Lock page background scroll while full-screen broadcast studio is mounted
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  // Auto-dismiss transient feedback toast
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Auto-scroll comments feed on new comments
  useEffect(() => {
    if (commentsScrollRef.current) {
      commentsScrollRef.current.scrollTop = commentsScrollRef.current.scrollHeight;
    }
  }, [comments.length]);

  const updateAndPropagate = useCallback(
    (next: LiveSession) => {
      setSession(next);
      onSessionChange(next);
    },
    [onSessionChange]
  );

  // Fetch fresh session, comments, and prepared Stage 2 server token scaffold
  useEffect(() => {
    let active = true;
    LiveService.getSession(session.id)
      .then((s) => {
        if (active) updateAndPropagate(s);
      })
      .catch(() => {});

    LiveCommentService.listComments(session.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {});

    if (session.status !== 'ENDED' && session.status !== 'CANCELLED') {
      LiveService.requestJoinToken(session.id)
        .then((tok) => {
          if (active) setTokenInfo(tok);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [session.id]);

  // Subscribe to WebSocket + Supabase Realtime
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
          setFeedback(`${payload.senderName} a envoyé ★ +${payload.points || 10}`);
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

  // Real local camera capture filling the full-screen canvas (supports front/rear camera flip)
  useEffect(() => {
    let cancelled = false;
    const shouldCapture =
      !myCamOff &&
      canPublishVideo &&
      session.status !== 'ENDED' &&
      session.status !== 'CANCELLED';

    if (!shouldCapture) {
      provider.releasePreviewStream(localStreamRef.current);
      localStreamRef.current = null;
      setLocalStream(null);
      setCameraError(null);
      return;
    }

    // Release previous stream before requesting new facingMode/deviceId (important on Android)
    provider.releasePreviewStream(localStreamRef.current);
    localStreamRef.current = null;

    provider
      .checkLocalMediaDevices({
        audio: false,
        video: true,
        facingMode,
        deviceId: selectedDeviceId,
      })
      .then(async (res) => {
        if (cancelled) {
          provider.releasePreviewStream(res.previewStream);
          return;
        }
        localStreamRef.current = res.previewStream;
        setLocalStream(res.previewStream);
        setCameraError(res.errorMessage || null);

        if (navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = devices.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId);
          setVideoDeviceIds(cams);
        }
      })
      .catch(() => {
        if (!cancelled) setCameraError('Impossible d’accéder à la caméra.');
      });

    return () => {
      cancelled = true;
    };
  }, [myCamOff, canPublishVideo, session.status, facingMode, selectedDeviceId, provider]);

  // Attach MediaStream to the active <video> element whenever stream or layout changes
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, session.mode, session.participants.length]);

  // Cleanup media stream on unmount
  useEffect(() => {
    return () => {
      provider.releasePreviewStream(localStreamRef.current);
      localStreamRef.current = null;
    };
  }, [provider]);

  // Search BLOU users to invite in Guests mode
  useEffect(() => {
    const q = inviteQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await apiFetch<{ users: UserProfile[] }>(
          `/api/users/search?q=${encodeURIComponent(q)}`
        );
        setSearchResults(res.users);
      } catch {
        setSearchResults([]);
      } finally {
        setSearchingUsers(false);
      }
    }, 260);
    return () => window.clearTimeout(timer);
  }, [inviteQuery]);

  const handleFlipCamera = () => {
    if (myCamOff || !canPublishVideo) {
      setFeedback('Activez d’abord votre caméra pour la retourner.');
      return;
    }
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);

    // If desktop/device has multiple named video inputs and no facingMode distinction, cycle deviceId too
    if (videoDeviceIds.length > 1) {
      const nextIdx = (activeDeviceIndex + 1) % videoDeviceIds.length;
      setActiveDeviceIndex(nextIdx);
      setSelectedDeviceId(videoDeviceIds[nextIdx]);
    } else {
      setSelectedDeviceId(undefined);
    }
  };

  const handleStatusTransition = async (next: LiveStatus) => {
    setBusyStatus(true);
    setFeedback(null);
    try {
      const updated = await LiveService.transitionStatus(session.id, next);
      updateAndPropagate(updated);
      if (next === 'ENDED' || next === 'CANCELLED') {
        provider.releasePreviewStream(localStreamRef.current);
        localStreamRef.current = null;
        setLocalStream(null);
      }
    } catch (err: any) {
      setFeedback(err?.message || 'Action impossible.');
    } finally {
      setBusyStatus(false);
    }
  };

  const handleCloseStudio = () => {
    if (isCreator && (session.status === 'LIVE' || session.status === 'PAUSED')) {
      setActiveSheet('closeConfirm');
      return;
    }
    provider.releasePreviewStream(localStreamRef.current);
    localStreamRef.current = null;
    onBack();
  };

  const handleToggleMic = async () => {
    if (!user) return;
    if (!canPublishAudio) {
      setFeedback('L’hôte a désactivé votre autorisation micro.');
      return;
    }
    try {
      const updated = await LiveParticipantService.updatePermissions(session.id, user.id, {
        isMuted: !myMuted,
      });
      updateAndPropagate(updated);
    } catch (err: any) {
      setFeedback(err?.message || 'Erreur microphone.');
    }
  };

  const handleToggleCamera = async () => {
    if (!user) return;
    if (!canPublishVideo) {
      setFeedback('L’hôte a désactivé votre autorisation caméra.');
      return;
    }
    try {
      const updated = await LiveParticipantService.updatePermissions(session.id, user.id, {
        isCameraOff: !myCamOff,
      });
      updateAndPropagate(updated);
    } catch (err: any) {
      setFeedback(err?.message || 'Erreur caméra.');
    }
  };

  const handleSwitchMode = async (nextMode: 'solo' | 'guests') => {
    if (!isCreator || session.mode === nextMode) return;
    setSavingSettings(true);
    try {
      const updated = await LiveService.updateSession(session.id, { mode: nextMode });
      updateAndPropagate(updated);
      if (nextMode === 'guests') setActiveSheet('guests');
    } catch (err: any) {
      setFeedback(err?.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveTitleAndVisibility = async (patch: { title?: string; visibility?: 'public' | 'private' }) => {
    if (!isCreator) return;
    setSavingSettings(true);
    try {
      const updated = await LiveService.updateSession(session.id, patch);
      updateAndPropagate(updated);
      setFeedback('Paramètres du direct mis à jour.');
    } catch (err: any) {
      setFeedback(err?.message || 'Impossible de mettre à jour.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleInviteUser = async (targetUser: UserProfile) => {
    setInvitingUserId(targetUser.id);
    setFeedback(null);
    try {
      const res = await LiveParticipantService.sendInvitation(session.id, {
        inviteeId: targetUser.id,
        role: inviteRole,
        canPublishAudio: inviteAudio,
        canPublishVideo: inviteVideo,
      });
      updateAndPropagate(res.live);
      setInviteQuery('');
      setSearchResults([]);
      setFeedback(`Invitation envoyée à @${targetUser.username}.`);
    } catch (err: any) {
      setFeedback(err?.message || 'Impossible d’envoyer l’invitation.');
    } finally {
      setInvitingUserId(null);
    }
  };

  const handleToggleGuestPermission = async (
    targetUserId: string,
    field: 'canPublishAudio' | 'canPublishVideo',
    value: boolean
  ) => {
    try {
      const updated = await LiveParticipantService.updatePermissions(session.id, targetUserId, {
        [field]: value,
      });
      updateAndPropagate(updated);
    } catch (err: any) {
      setFeedback(err?.message);
    }
  };

  const handleRemoveOrLeave = async (targetUserId: string) => {
    try {
      const updated = await LiveParticipantService.removeOrLeaveParticipant(session.id, targetUserId);
      updateAndPropagate(updated);
      if (targetUserId === user?.id) {
        provider.releasePreviewStream(localStreamRef.current);
        localStreamRef.current = null;
        onBack();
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
      setFeedback(err?.message || 'Impossible d’envoyer le commentaire.');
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
      setFeedback(`Réaction ${reaction} envoyée`);
    } catch (err: any) {
      setFeedback(err?.message);
    }
  };

  const handleShareLive = async () => {
    const shareUrl = `${window.location.origin}/?live=${encodeURIComponent(session.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: session.title,
          text: `Rejoignez mon direct sur BLOU LIVE`,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setFeedback('Lien du LIVE copié.');
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // ignore
    }
  };

  const activeParticipants = session.participants.filter(
    (p) => p.status === 'joined' || p.status === 'invited'
  );
  const pinnedComment = comments.find((c) => c.isPinned);
  const canInteractComments = session.status === 'LIVE' || session.status === 'PAUSED';
  const totalReactions = Object.values(session.reactionCounts || {}).reduce((acc, n) => acc + n, 0);

  const creatorFullName = session.creator
    ? `${session.creator.firstName} ${session.creator.lastName}`.trim()
    : `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'BLOU';

  const guestGridClass =
    activeParticipants.length === 2
      ? 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1'
      : activeParticipants.length <= 4
      ? 'grid-cols-2 grid-rows-2'
      : 'grid-cols-2 md:grid-cols-3 auto-rows-fr';

  return (
    <div className="fixed inset-0 z-50 h-dvh w-screen bg-[#080808] text-white overflow-hidden select-none">
      {/* FULL-BLEED IMMERSIVE VIDEO STAGE (No outer card, no rectangular frame, object-fit: cover) */}
      <div className="absolute inset-0 w-full h-full bg-[#080808]">
        {session.mode === 'guests' && activeParticipants.length > 1 ? (
          <div className={`w-full h-full grid gap-[1px] bg-white/10 ${guestGridClass}`}>
            {activeParticipants.map((p) => {
              const isSelf = p.userId === user?.id;
              const pName = `${p.profile.firstName} ${p.profile.lastName}`.trim();
              const isOwnerRow = p.userId === session.creatorId;
              return (
                <div
                  key={p.userId}
                  className="relative w-full h-full overflow-hidden bg-[#101010] flex items-center justify-center"
                >
                  {isSelf && localStream && !myCamOff ? (
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`absolute inset-0 w-full h-full object-cover ${
                        facingMode === 'user' ? 'scale-x-[-1]' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 px-4 text-center">
                      <Avatar src={p.profile.avatarUrl} name={pName} size="lg" />
                      <p className="text-xs font-semibold text-white">{pName}</p>
                      <p className="text-[11px] text-white/65">
                        {p.status === 'invited'
                          ? 'Invitation envoyée…'
                          : isSelf && myCamOff
                          ? 'Caméra coupée'
                          : 'Flux distant prêt (étape 2)'}
                      </p>
                    </div>
                  )}

                  {/* Participant subtle bottom label & host quick control */}
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-auto">
                    <span className="px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[11px] font-medium truncate">
                      {pName} {isSelf ? '(Vous)' : p.role === 'cohost' ? '· Co-hôte' : ''}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      {isHostOrCohost && !isOwnerRow && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleGuestPermission(p.userId, 'canPublishAudio', !p.canPublishAudio)
                            }
                            aria-label="Couper/autoriser le micro"
                            className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center"
                          >
                            {p.canPublishAudio ? (
                              <Mic className="w-3.5 h-3.5 text-white" />
                            ) : (
                              <MicOff className="w-3.5 h-3.5 text-red-400" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveOrLeave(p.userId)}
                            aria-label="Retirer participant"
                            className="w-8 h-8 rounded-full bg-black/60 backdrop-blur-sm flex items-center justify-center"
                          >
                            <UserMinus className="w-3.5 h-3.5 text-red-400" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {localStream && !myCamOff ? (
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 w-full h-full object-cover ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            ) : (
              <div className="absolute inset-0 w-full h-full flex flex-col items-center justify-center px-6 text-center bg-gradient-to-b from-[#141414] via-[#0B0B0B] to-[#080808]">
                <Avatar
                  src={session.creator?.avatarUrl || user?.avatarUrl}
                  name={creatorFullName}
                  size="lg"
                />
                <p className="mt-3 text-sm font-semibold text-white">
                  {session.status === 'ENDED'
                    ? 'Ce LIVE est terminé'
                    : session.status === 'CANCELLED'
                    ? 'Ce LIVE a été annulé'
                    : myCamOff
                    ? 'Caméra désactivée'
                    : cameraError || 'Caméra en attente d’autorisation'}
                </p>
                <p className="mt-1 text-xs text-white/60 max-w-xs">
                  {session.status === 'LIVE'
                    ? 'Les commentaires, invitations et réactions sont actifs en temps réel.'
                    : `Statut : ${t.live.statuses[session.status]}`}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* TOP & BOTTOM CONTRAST SCRIMS FOR LEGIBILITY OVER VIDEO */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/75 via-black/30 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/85 via-black/45 to-transparent z-10" />

      {/* TOP OVERLAY BAR */}
      <header className="absolute inset-x-0 top-0 z-20 pt-safe">
        <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 pt-3 pb-2 flex items-start justify-between gap-2">
          {/* Creator Info, Badge, Duration, LIVE Status & Viewer Count */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="flex items-center gap-2 bg-black/45 backdrop-blur-md border border-white/15 rounded-full py-1 pl-1 pr-3 min-w-0">
              <Avatar
                src={session.creator?.avatarUrl || user?.avatarUrl}
                name={creatorFullName}
                size="sm"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold leading-tight truncate max-w-[115px] sm:max-w-[190px]">
                    {session.title}
                  </p>
                  <LiveBadgeChip badge={session.creatorBadge} variant="overlay" showPoints />
                </div>
                <p className="text-[10px] text-white/75 truncate leading-tight inline-flex items-center gap-1.5">
                  <span>{creatorFullName}</span>
                  {session.status === 'LIVE' && (
                    <span className="font-mono-tabular inline-flex items-center gap-0.5">
                      · <Clock className="w-2.5 h-2.5" /> {elapsedText}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {session.status === 'LIVE' ? (
              <div className="inline-flex items-center gap-2 bg-black/45 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-wider uppercase text-white">
                  <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                  LIVE
                </span>
                <span className="text-white/40 text-xs">·</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular">
                  <Eye className="w-3.5 h-3.5" />
                  {session.viewerCount}
                </span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 bg-black/45 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5 shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-white/90">
                  {t.live.statuses[session.status]}
                </span>
                <span className="text-white/40 text-xs">·</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono-tabular">
                  <Eye className="w-3.5 h-3.5" />
                  {session.viewerCount}
                </span>
              </div>
            )}
          </div>

          {/* Top Right: Active Viewers Strip + Live Settings + Close (X) */}
          <div className="flex items-center gap-2 shrink-0">
            {session.activeViewers && session.activeViewers.length > 0 && (
              <div className="hidden sm:flex items-center -space-x-2 pr-1">
                {session.activeViewers.slice(0, 4).map((v) => (
                  <div key={v.id} className="ring-2 ring-[#080808] rounded-full">
                    <Avatar src={v.avatarUrl} name={`${v.firstName} ${v.lastName}`.trim() || 'BLOU'} size="xs" />
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setActiveSheet((s) => (s === 'settings' ? 'none' : 'settings'))}
              aria-label="Paramètres du direct"
              className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 hover:bg-black/65 flex items-center justify-center transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleCloseStudio}
              aria-label={t.common.close}
              className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 hover:bg-black/65 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Transient Notification Toast */}
        {feedback && (
          <div className="mx-auto mt-1 max-w-xs px-3.5 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-center text-[11px] font-medium text-white">
            {feedback}
          </div>
        )}
      </header>

      {/* RIGHT VERTICAL FLOATING CONTROL RAIL */}
      <aside className="absolute right-3 sm:right-6 top-[calc(env(safe-area-inset-top,0px)+68px)] bottom-[124px] z-20 flex flex-col justify-end items-center gap-2.5 sm:gap-3.5 overflow-y-auto py-1">
        <button
          type="button"
          onClick={handleFlipCamera}
          aria-label="Retourner la caméra"
          className="flex flex-col items-center gap-1 group"
        >
          <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/15 group-hover:bg-black/65 flex items-center justify-center transition-colors">
            <SwitchCamera className="w-5 h-5" />
          </span>
          <span className="text-[10px] font-medium text-white/90 drop-shadow">Retourner</span>
        </button>

        <button
          type="button"
          onClick={handleToggleMic}
          disabled={!canPublishAudio}
          aria-label={myMuted ? 'Activer le microphone' : 'Couper le microphone'}
          className="flex flex-col items-center gap-1 group disabled:opacity-45"
        >
          <span
            className={`w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
              !myMuted && canPublishAudio
                ? 'bg-black/45 border-white/15 group-hover:bg-black/65 text-white'
                : 'bg-white text-[#080808] border-white'
            }`}
          >
            {!myMuted && canPublishAudio ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </span>
          <span className="text-[10px] font-medium text-white/90 drop-shadow">
            {!canPublishAudio ? 'Bloqué' : myMuted ? 'Micro off' : 'Micro'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleToggleCamera}
          disabled={!canPublishVideo}
          aria-label={myCamOff ? 'Activer la caméra' : 'Couper la caméra'}
          className="flex flex-col items-center gap-1 group disabled:opacity-45"
        >
          <span
            className={`w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
              !myCamOff && canPublishVideo
                ? 'bg-black/45 border-white/15 group-hover:bg-black/65 text-white'
                : 'bg-white text-[#080808] border-white'
            }`}
          >
            {!myCamOff && canPublishVideo ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
          </span>
          <span className="text-[10px] font-medium text-white/90 drop-shadow">
            {!canPublishVideo ? 'Bloqué' : myCamOff ? 'Cam. off' : 'Caméra'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSheet((s) => (s === 'guests' ? 'none' : 'guests'))}
          aria-label="Inviter des participants"
          className="flex flex-col items-center gap-1 group relative"
        >
          <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/15 group-hover:bg-black/65 flex items-center justify-center transition-colors">
            <UserPlus className="w-5 h-5" />
          </span>
          {activeParticipants.length > 1 && (
            <span className="absolute -top-1 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#080808] text-[10px] font-mono-tabular font-bold flex items-center justify-center">
              {activeParticipants.length}
            </span>
          )}
          <span className="text-[10px] font-medium text-white/90 drop-shadow">Inviter</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSheet((s) => (s === 'settings' ? 'none' : 'settings'))}
          aria-label="Paramètres"
          className="flex flex-col items-center gap-1 group"
        >
          <span className="w-11 h-11 rounded-full bg-black/45 backdrop-blur-md border border-white/15 group-hover:bg-black/65 flex items-center justify-center transition-colors">
            <Settings className="w-5 h-5" />
          </span>
          <span className="text-[10px] font-medium text-white/90 drop-shadow">Options</span>
        </button>
      </aside>

      {/* RISING FLOATING REACTIONS STREAM */}
      <div className="pointer-events-none fixed right-16 sm:right-24 bottom-24 z-20 flex flex-col items-end gap-1">
        {floatingReactions.map((item) => (
          <span
            key={item.id}
            className="blou-reaction-float inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-sm border border-white/20 text-sm font-semibold text-white"
          >
            {item.symbol}
          </span>
        ))}
      </div>

      {/* BOTTOM OVERLAY: REALTIME COMMENTS FEED + BOTTOM CONTROL BAR */}
      <footer className="absolute inset-x-0 bottom-0 z-20 pb-safe">
        <div className="max-w-6xl mx-auto w-full px-3 sm:px-6 pb-3 space-y-2.5">
          {/* If session is PREPARING / SCHEDULED / PAUSED, offer instant Go Live / Resume CTA */}
          {isCreator && canTransitionLiveStatus(session.status, 'LIVE') && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyStatus}
                onClick={() => handleStatusTransition('LIVE')}
                className="min-h-[42px] px-4 py-2 rounded-full bg-white text-[#080808] text-xs font-bold inline-flex items-center gap-2 shadow-lg disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{session.status === 'PAUSED' ? 'Reprendre le LIVE' : 'Passer en LIVE'}</span>
              </button>
            </div>
          )}

          {/* Pinned Comment & Live Comments Feed */}
          <div className="max-w-md pr-16 space-y-1.5">
            {pinnedComment && (
              <div className="bg-black/55 backdrop-blur-md border border-white/15 rounded-xl px-3 py-1.5 flex items-center gap-2">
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
              className="max-h-[24vh] sm:max-h-[28vh] overflow-y-auto space-y-1.5 pr-1"
            >
              {comments.length === 0 ? (
                <p className="text-[11px] text-white/60 px-1">
                  Les commentaires et réactions en direct apparaîtront ici.
                </p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className="inline-flex items-start gap-2 max-w-full bg-black/40 backdrop-blur-sm border border-white/10 rounded-xl px-2.5 py-1.5"
                  >
                    <Avatar
                      src={c.author?.avatarUrl}
                      name={`${c.author?.firstName || ''} ${c.author?.lastName || ''}`.trim() || 'BLOU'}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs leading-snug break-words">
                        <LiveBadgeChip badge={c.authorBadge} variant="overlay" showVerified={false} />
                        <span className="font-semibold text-white/95">
                          {c.author?.firstName || c.author?.username}
                        </span>
                        <span className="text-white/90">{c.content}</span>
                      </div>
                    </div>

                    {isHostOrCohost && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => LiveCommentService.togglePinComment(session.id, c.id).catch(() => {})}
                          aria-label="Épingler"
                          className="p-1 text-white/60 hover:text-white"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => LiveCommentService.deleteComment(session.id, c.id).catch(() => {})}
                          aria-label={t.common.delete}
                          className="p-1 text-white/60 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Floating Reaction Picker Strip */}
          {showReactionTray && (
            <div className="flex items-center justify-end">
              <div className="inline-flex items-center gap-1.5 bg-black/75 backdrop-blur-md border border-white/15 rounded-full px-2.5 py-1.5">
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

          {/* Bottom Bar: Comment Input + Reactions + Share + End LIVE */}
          <div className="flex items-center gap-2">
            <form onSubmit={handleSendComment} className="flex-1 min-w-0 flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  maxLength={500}
                  disabled={!canInteractComments}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={
                    canInteractComments ? 'Commenter…' : 'Commentaires inactifs'
                  }
                  className="w-full min-h-[44px] pl-4 pr-11 py-2 text-xs rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-white placeholder:text-white/65 outline-none focus:border-white disabled:opacity-50"
                />
                {commentText.trim() && (
                  <button
                    type="submit"
                    disabled={sendingComment || !canInteractComments}
                    aria-label="Envoyer le commentaire"
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white text-[#080808] flex items-center justify-center disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </form>

            {/* Reactions Button */}
            <button
              type="button"
              disabled={session.status !== 'LIVE'}
              onClick={() => setShowReactionTray((v) => !v)}
              aria-label="Réactions"
              className="relative min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-md border border-white/20 hover:bg-black/65 flex items-center justify-center disabled:opacity-45 shrink-0"
            >
              <Heart className="w-4 h-4" />
              {totalReactions > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#080808] text-[9px] font-mono-tabular font-bold flex items-center justify-center">
                  {totalReactions > 99 ? '99+' : totalReactions}
                </span>
              )}
            </button>

            {/* Share Button */}
            <button
              type="button"
              onClick={handleShareLive}
              aria-label={t.live.share}
              className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 backdrop-blur-md border border-white/20 hover:bg-black/65 flex items-center justify-center shrink-0"
            >
              {copiedShare ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            </button>

            {/* End LIVE / Leave Button */}
            {isCreator ? (
              canTransitionLiveStatus(session.status, 'ENDED') ? (
                <button
                  type="button"
                  disabled={busyStatus}
                  onClick={() => handleStatusTransition('ENDED')}
                  className="min-h-[44px] px-3.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Terminer</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCloseStudio}
                  className="min-h-[44px] px-3.5 rounded-full bg-white text-[#080808] text-xs font-semibold shrink-0"
                >
                  Fermer
                </button>
              )
            ) : (
              myParticipant?.status === 'joined' && (
                <button
                  type="button"
                  onClick={() => handleRemoveOrLeave(user!.id)}
                  className="min-h-[44px] px-3.5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0"
                >
                  Quitter
                </button>
              )
            )}
          </div>
        </div>
      </footer>

      {/* TRANSLUCENT OVERLAY SHEETS (Guests / Settings / Close Confirmation) */}
      {activeSheet !== 'none' && (
        <div
          className="fixed inset-0 z-30 bg-black/55 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-6"
          onClick={() => setActiveSheet('none')}
        >
          <div
            className="w-full md:max-w-lg max-h-[82dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-[#111111]/95 backdrop-blur-xl border border-white/15 text-white overflow-hidden pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sheet Grab Handle & Header */}
            <div className="shrink-0 px-5 pt-3 pb-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold truncate">
                  {activeSheet === 'guests'
                    ? 'Invités & Participants'
                    : activeSheet === 'settings'
                    ? 'Paramètres du direct'
                    : 'Quitter le studio LIVE ?'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet('none')}
                className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
              {/* CLOSE CONFIRMATION */}
              {activeSheet === 'closeConfirm' && (
                <div className="space-y-4">
                  <p className="text-xs text-white/75 leading-relaxed">
                    Votre diffusion est actuellement active. Souhaitez-vous mettre fin au LIVE pour tous les spectateurs ou simplement revenir à BLOU LIVE ?
                  </p>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={busyStatus}
                      onClick={async () => {
                        await handleStatusTransition('ENDED');
                        setActiveSheet('none');
                        onBack();
                      }}
                      className="min-h-[44px] w-full rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      Terminer le LIVE maintenant
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        provider.releasePreviewStream(localStreamRef.current);
                        localStreamRef.current = null;
                        setActiveSheet('none');
                        onBack();
                      }}
                      className="min-h-[44px] w-full rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold"
                    >
                      Revenir à BLOU LIVE (laisser actif)
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSheet('none')}
                      className="min-h-[44px] w-full rounded-xl border border-white/15 text-xs font-semibold text-white/80"
                    >
                      {t.common.cancel}
                    </button>
                  </div>
                </div>
              )}

              {/* GUESTS & INVITATIONS SHEET */}
              {activeSheet === 'guests' && (
                <>
                  {isCreator && session.status !== 'ENDED' && session.status !== 'CANCELLED' && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-white/5 border border-white/10 p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">Mode de diffusion</p>
                        <p className="text-[11px] text-white/60">
                          {session.mode === 'guests' ? 'Multi-intervenants activé' : 'Solo uniquement'}
                        </p>
                      </div>
                      <div className="inline-flex rounded-lg bg-black/50 border border-white/15 p-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() => handleSwitchMode('solo')}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                            session.mode === 'solo' ? 'bg-white text-[#080808]' : 'text-white/70'
                          }`}
                        >
                          Solo
                        </button>
                        <button
                          type="button"
                          disabled={savingSettings}
                          onClick={() => handleSwitchMode('guests')}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                            session.mode === 'guests' ? 'bg-white text-[#080808]' : 'text-white/70'
                          }`}
                        >
                          Invités
                        </button>
                      </div>
                    </div>
                  )}

                  {isHostOrCohost && session.status !== 'ENDED' && session.status !== 'CANCELLED' && (
                    <div className="space-y-3">
                      <p className="text-xs font-semibold">Inviter un participant</p>
                      <div className="relative">
                        <Search className="w-4 h-4 text-white/50 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={inviteQuery}
                          onChange={(e) => setInviteQuery(e.target.value)}
                          placeholder="Rechercher @username ou nom…"
                          className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-white/50 outline-none focus:border-white"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inviteAudio}
                            onChange={(e) => setInviteAudio(e.target.checked)}
                            className="accent-white"
                          />
                          <span>Micro</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inviteVideo}
                            onChange={(e) => setInviteVideo(e.target.checked)}
                            className="accent-white"
                          />
                          <span>Caméra</span>
                        </label>

                        <div className="inline-flex rounded-lg bg-white/5 border border-white/15 overflow-hidden ml-auto">
                          <button
                            type="button"
                            onClick={() => setInviteRole('guest')}
                            className={`px-2.5 py-1 text-[11px] font-semibold ${
                              inviteRole === 'guest' ? 'bg-white text-[#080808]' : 'text-white/70'
                            }`}
                          >
                            Invité
                          </button>
                          <button
                            type="button"
                            onClick={() => setInviteRole('cohost')}
                            className={`px-2.5 py-1 text-[11px] font-semibold ${
                              inviteRole === 'cohost' ? 'bg-white text-[#080808]' : 'text-white/70'
                            }`}
                          >
                            Co-hôte
                          </button>
                        </div>
                      </div>

                      {searchingUsers && <p className="text-[11px] text-white/60">Recherche…</p>}

                      {searchResults.length > 0 && (
                        <div className="divide-y divide-white/10 rounded-xl border border-white/15 bg-white/5 max-h-44 overflow-y-auto">
                          {searchResults.map((u) => (
                            <div key={u.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar src={u.avatarUrl} name={`${u.firstName} ${u.lastName}`} size="sm" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">
                                    {u.firstName} {u.lastName}
                                  </p>
                                  <p className="text-[11px] text-white/60 font-mono-tabular truncate">
                                    @{u.username}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={invitingUserId === u.id}
                                onClick={() => handleInviteUser(u)}
                                className="min-h-[34px] px-3 py-1 rounded-lg bg-white text-[#080808] text-xs font-semibold shrink-0"
                              >
                                Inviter
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-white/70">
                      Participants ({session.participants.length})
                    </p>
                    <div className="divide-y divide-white/10 rounded-xl border border-white/15 bg-white/5">
                      {session.participants.map((p) => {
                        const pName = `${p.profile.firstName} ${p.profile.lastName}`.trim();
                        const isOwnerRow = p.userId === session.creatorId;
                        return (
                          <div key={p.userId} className="p-3 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar src={p.profile.avatarUrl} name={pName} size="sm" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">
                                  {pName} {p.userId === user?.id ? '(Vous)' : ''}
                                </p>
                                <p className="text-[11px] text-white/60 truncate">
                                  {p.role === 'host' ? 'Créateur' : p.role === 'cohost' ? 'Co-hôte' : 'Invité'} ·{' '}
                                  {p.status === 'joined'
                                    ? 'Sur scène'
                                    : p.status === 'invited'
                                    ? 'Invité'
                                    : p.status === 'removed'
                                    ? 'Retiré'
                                    : 'Parti'}
                                </p>
                              </div>
                            </div>

                            {isHostOrCohost && !isOwnerRow && p.status !== 'removed' && p.status !== 'left' && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleGuestPermission(p.userId, 'canPublishAudio', !p.canPublishAudio)
                                  }
                                  aria-label="Autoriser/couper micro"
                                  className={`w-9 h-9 rounded-lg border flex items-center justify-center ${
                                    p.canPublishAudio
                                      ? 'border-white/20 text-white'
                                      : 'bg-white text-[#080808] border-white'
                                  }`}
                                >
                                  {p.canPublishAudio ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleToggleGuestPermission(p.userId, 'canPublishVideo', !p.canPublishVideo)
                                  }
                                  aria-label="Autoriser/couper caméra"
                                  className={`w-9 h-9 rounded-lg border flex items-center justify-center ${
                                    p.canPublishVideo
                                      ? 'border-white/20 text-white'
                                      : 'bg-white text-[#080808] border-white'
                                  }`}
                                >
                                  {p.canPublishVideo ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveOrLeave(p.userId)}
                                  aria-label="Retirer invité"
                                  className="w-9 h-9 rounded-lg border border-red-400/50 text-red-400 flex items-center justify-center"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* LIVE SETTINGS SHEET */}
              {activeSheet === 'settings' && (
                <div className="space-y-4">
                  {isCreator && (
                    <>
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-white/60">
                          Titre du direct
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={100}
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="flex-1 min-h-[42px] px-3 py-2 text-xs rounded-xl bg-white/10 border border-white/15 text-white outline-none focus:border-white"
                          />
                          <button
                            type="button"
                            disabled={savingSettings || editTitle.trim().length < 3}
                            onClick={() => handleSaveTitleAndVisibility({ title: editTitle.trim() })}
                            className="min-h-[42px] px-3.5 rounded-xl bg-white text-[#080808] text-xs font-semibold disabled:opacity-40"
                          >
                            Enregistrer
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-white/60">
                          Visibilité
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() => handleSaveTitleAndVisibility({ visibility: 'public' })}
                            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                              session.visibility === 'public'
                                ? 'bg-white text-[#080808] border-white'
                                : 'bg-white/5 border-white/15 text-white/80'
                            }`}
                          >
                            <Globe className="w-3.5 h-3.5" />
                            <span>{t.live.visibilityPublic}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() => handleSaveTitleAndVisibility({ visibility: 'private' })}
                            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                              session.visibility === 'private'
                                ? 'bg-white text-[#080808] border-white'
                                : 'bg-white/5 border-white/15 text-white/80'
                            }`}
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>{t.live.visibilityPrivate}</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-white/60">
                          Mode du direct
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() => handleSwitchMode('solo')}
                            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                              session.mode === 'solo'
                                ? 'bg-white text-[#080808] border-white'
                                : 'bg-white/5 border-white/15 text-white/80'
                            }`}
                          >
                            <User className="w-3.5 h-3.5" />
                            <span>{t.live.modeSolo}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingSettings}
                            onClick={() => handleSwitchMode('guests')}
                            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
                              session.mode === 'guests'
                                ? 'bg-white text-[#080808] border-white'
                                : 'bg-white/5 border-white/15 text-white/80'
                            }`}
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>{t.live.modeGuests}</span>
                          </button>
                        </div>
                      </div>

                      {/* Broadcast lifecycle state controls */}
                      <div className="pt-2 border-t border-white/10 space-y-2">
                        <p className="text-[11px] font-medium text-white/60">Contrôle de session</p>
                        <div className="flex flex-wrap gap-2">
                          {canTransitionLiveStatus(session.status, 'PAUSED') && (
                            <button
                              type="button"
                              disabled={busyStatus}
                              onClick={() => handleStatusTransition('PAUSED')}
                              className="min-h-[42px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Pause className="w-3.5 h-3.5" />
                              <span>Mettre en pause</span>
                            </button>
                          )}

                          {canTransitionLiveStatus(session.status, 'LIVE') && (
                            <button
                              type="button"
                              disabled={busyStatus}
                              onClick={() => handleStatusTransition('LIVE')}
                              className="min-h-[42px] px-3.5 rounded-xl bg-white text-[#080808] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Radio className="w-3.5 h-3.5" />
                              <span>{session.status === 'PAUSED' ? 'Reprendre' : 'Passer en LIVE'}</span>
                            </button>
                          )}

                          {canTransitionLiveStatus(session.status, 'CANCELLED') && (
                            <button
                              type="button"
                              disabled={busyStatus}
                              onClick={() => handleStatusTransition('CANCELLED')}
                              className="min-h-[42px] px-3.5 rounded-xl border border-red-400/50 text-red-400 text-xs font-semibold"
                            >
                              Annuler la session
                            </button>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Stage 2 LiveKit metadata */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-3 space-y-1 text-[11px] text-white/70">
                    <p className="font-semibold text-white">Architecture LiveKit (Étape 2 prête)</p>
                    <p>Catégorie : {t.live.categories[session.category]}</p>
                    {tokenInfo && (
                      <p className="font-mono-tabular truncate">
                        Salle : {tokenInfo.roomName} · Rôle : {tokenInfo.role}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
