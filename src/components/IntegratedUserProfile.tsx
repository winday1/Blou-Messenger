import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Flag,
  Loader2,
  MapPin,
  MessageSquare,
  ShieldAlert,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { formatLocalTime, getCountryByIso } from '../data/countries';
import { apiFetch } from '../services/api';
import type { PublicUserSearchItem } from '../types/blou';
import { Avatar } from './Avatar';
import { ConnectionRequestModal } from './ConnectionRequestModal';

interface IntegratedUserProfileProps {
  targetUser: PublicUserSearchItem;
  onBack: () => void;
  onOpenChat: (userId: string) => Promise<void>;
  onProfileUpdated?: (updated: PublicUserSearchItem) => void;
}

export function IntegratedUserProfile({
  targetUser,
  onBack,
  onOpenChat,
  onProfileUpdated,
}: IntegratedUserProfileProps) {
  const { user: currentUser, language, t, refreshConnectionRequests, wsSignalListeners } = useBlou();
  const [profile, setProfile] = useState<PublicUserSearchItem>(targetUser);
  const [loading, setLoading] = useState(true);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reportMode, setReportMode] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [copiedBlouId, setCopiedBlouId] = useState(false);

  useEffect(() => {
    setProfile(targetUser);
    setFeedback(null);
    setError(null);
    setReportMode(false);
    setReportReason('');
    setCopiedBlouId(false);
    let active = true;
    setLoading(true);
    apiFetch<{ user: PublicUserSearchItem }>(`/api/users/by-username/${encodeURIComponent(targetUser.username)}`)
      .then((res) => {
        if (!active) return;
        setProfile(res.user);
        onProfileUpdated?.(res.user);
      })
      .catch(() => {
        // Keep passed search item snapshot if lookup fails transiently
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [targetUser.id, targetUser.username]);

  // Real-time synchronization when the peer accepts/declines/cancels or sends a request
  useEffect(() => {
    const listener = (event: string, payload: any) => {
      if (
        (event === 'connection:updated' && payload?.peerId === profile.id) ||
        (event === 'connection:request' && payload?.senderId === profile.id)
      ) {
        apiFetch<{ user: PublicUserSearchItem }>(`/api/users/by-username/${encodeURIComponent(profile.username)}`)
          .then((res) => {
            setProfile(res.user);
            onProfileUpdated?.(res.user);
          })
          .catch(() => {});
      }
    };
    wsSignalListeners.current.add(listener);
    return () => {
      wsSignalListeners.current.delete(listener);
    };
  }, [profile.id, profile.username, wsSignalListeners, onProfileUpdated]);

  const handleRespond = async (action: 'accept' | 'decline') => {
    const reqId = profile.connection?.id;
    if (!reqId || busyAction) return;
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        connection: {
          isContact: boolean;
          isMutualContact: boolean;
          canMessage: boolean;
          messageRestrictionReason: string | null;
          connection: PublicUserSearchItem['connection'];
        };
      }>(`/api/connections/requests/${encodeURIComponent(reqId)}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const next: PublicUserSearchItem = {
        ...profile,
        ...res.connection,
      };
      setProfile(next);
      onProfileUpdated?.(next);
      setFeedback(action === 'accept' ? 'Demande acceptée. Vous êtes désormais connectés.' : 'Demande refusée.');
      refreshConnectionRequests().catch(() => {});
    } catch (err: any) {
      setError(err?.message || 'Action impossible.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancel = async () => {
    const reqId = profile.connection?.id;
    if (!reqId || busyAction) return;
    setBusyAction(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        connection: {
          isContact: boolean;
          isMutualContact: boolean;
          canMessage: boolean;
          messageRestrictionReason: string | null;
          connection: PublicUserSearchItem['connection'];
        };
      }>(`/api/connections/requests/${encodeURIComponent(reqId)}/cancel`, {
        method: 'POST',
      });
      const next: PublicUserSearchItem = {
        ...profile,
        ...res.connection,
      };
      setProfile(next);
      onProfileUpdated?.(next);
      setFeedback('Demande de connexion annulée.');
      refreshConnectionRequests().catch(() => {});
    } catch (err: any) {
      setError(err?.message || 'Annulation impossible.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartMessage = async () => {
    if (openingChat) return;
    setOpeningChat(true);
    setError(null);
    try {
      await onOpenChat(profile.id);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’ouvrir la discussion.');
    } finally {
      setOpeningChat(false);
    }
  };

  const handleBlock = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/api/blocked', {
        method: 'POST',
        body: JSON.stringify({ userId: profile.id }),
      });
      setFeedback('Utilisateur bloqué.');
    } catch (err: any) {
      setError(err?.message || 'Action impossible.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportReason.trim() || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ reportedUserId: profile.id, reason: reportReason.trim() }),
      });
      setReportMode(false);
      setReportReason('');
      setFeedback('Signalement enregistré.');
    } catch (err: any) {
      setError(err?.message || 'Impossible d’envoyer le signalement.');
    } finally {
      setBusyAction(false);
    }
  };

  const country = getCountryByIso(profile.countryCode);
  const conn = profile.connection;
  const connStatus = conn?.status || (profile.isMutualContact ? 'accepted' : 'none');
  const connDirection = conn?.direction || null;
  const isMe = profile.id === currentUser?.id;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808]">
      {/* Top Bar preserving search query & results on Back */}
      <div className="shrink-0 h-14 px-3 md:px-5 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] -ml-1.5 px-2.5 rounded-lg inline-flex items-center gap-2 text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Retour aux résultats</span>
        </button>

        <span className="text-xs font-mono-tabular text-[#8A8A8A] truncate">
          @{profile.username}
        </span>
      </div>

      {/* Scrollable Profile Body */}
      <div className="flex-1 overflow-y-auto px-4 py-8 md:px-8">
        <div className="max-w-lg mx-auto space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <Avatar
              src={profile.avatarUrl}
              name={`${profile.firstName} ${profile.lastName}`}
              size="xl"
              isOnline={profile.isOnline}
            />

            <div>
              <h2 className="text-xl font-semibold text-[#080808] dark:text-white">
                {profile.firstName} {profile.lastName}
              </h2>
              <p className="text-sm font-mono-tabular text-[#8A8A8A] mt-0.5">
                @{profile.username}
              </p>
              {profile.blouId && (
                <div className="mt-1 inline-flex items-center justify-center gap-1.5">
                  <span className="text-xs font-mono-tabular tracking-wider text-[#8A8A8A]">
                    {profile.blouId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(profile.blouId || '');
                      setCopiedBlouId(true);
                      window.setTimeout(() => setCopiedBlouId(false), 1800);
                    }}
                    aria-label="Copier le BLOU ID"
                    className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-md text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
                  >
                    {copiedBlouId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {copiedBlouId && (
                    <span className="text-[11px] text-[#8A8A8A]">Copié</span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-[#8A8A8A]">
              <span>
                {country.flag} {country.name}
              </span>
              {profile.city && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    {profile.city}
                  </span>
                </>
              )}
              {profile.isOnline ? (
                <>
                  <span>·</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {t.chats.online}
                  </span>
                </>
              ) : profile.lastSeenAt ? (
                <>
                  <span>·</span>
                  <span>Vu à {formatLocalTime(profile.lastSeenAt, language)}</span>
                </>
              ) : null}
            </div>

            {profile.bio && (
              <p className="text-sm text-[#080808] dark:text-neutral-200 max-w-md leading-relaxed pt-1">
                {profile.bio}
              </p>
            )}
          </div>

          {loading && (
            <div className="flex items-center justify-center gap-2 text-xs text-[#8A8A8A]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Actualisation du profil...</span>
            </div>
          )}

          {feedback && (
            <div className="px-4 py-2.5 rounded-xl bg-[#F5F5F5] dark:bg-[#151515] border border-[#EAEAEA] dark:border-[#242424] text-xs text-center font-medium text-[#080808] dark:text-white">
              {feedback}
            </div>
          )}

          {error && (
            <div className="px-4 py-2.5 rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 text-xs text-center font-medium text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {!isMe && (
            <div className="space-y-4 pt-2">
              {/* Connection Status + Actions */}
              <div className="p-4 rounded-2xl border border-[#EAEAEA] dark:border-[#242424] bg-[#FAFAFA] dark:bg-[#0E0E0E] space-y-3">
                {connStatus === 'accepted' ? (
                  <div className="flex items-center justify-center gap-2 py-1 text-sm font-semibold text-[#080808] dark:text-white">
                    <UserCheck className="w-4 h-4" />
                    <span>Connecté</span>
                  </div>
                ) : connStatus === 'pending' && connDirection === 'outgoing' ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-center gap-2 text-xs font-medium text-[#8A8A8A]">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Demande de connexion en attente</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCancel}
                      disabled={busyAction}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#2A2A2A] bg-white dark:bg-[#141414] text-xs font-semibold text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] transition-colors disabled:opacity-50"
                    >
                      {busyAction ? 'Annulation...' : 'Annuler la demande'}
                    </button>
                  </div>
                ) : connStatus === 'pending' && connDirection === 'incoming' ? (
                  <div className="space-y-3">
                    <p className="text-xs text-center font-medium text-[#080808] dark:text-white">
                      {profile.firstName} souhaite se connecter avec vous
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleRespond('decline')}
                        disabled={busyAction}
                        className="min-h-[44px] px-3 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#2A2A2A] bg-white dark:bg-[#141414] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Refuser</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespond('accept')}
                        disabled={busyAction}
                        className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accepter</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {connStatus === 'declined' && (
                      <p className="text-[11px] text-center text-[#8A8A8A]">
                        Demande précédente refusée
                      </p>
                    )}
                    {connStatus === 'cancelled' && (
                      <p className="text-[11px] text-center text-[#8A8A8A]">
                        Demande précédente annulée
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRequestModal(true)}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Se connecter</span>
                    </button>
                  </div>
                )}

                {/* Direct Messaging Action respecting privacy policy */}
                {profile.canMessage !== false ? (
                  <button
                    type="button"
                    onClick={handleStartMessage}
                    disabled={openingChat}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#2A2A2A] bg-white dark:bg-[#141414] text-sm font-semibold text-[#080808] dark:text-white inline-flex items-center justify-center gap-2 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] transition-colors disabled:opacity-50"
                  >
                    {openingChat ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <MessageSquare className="w-4 h-4" />
                    )}
                    <span>{t.common.sendMessage}</span>
                  </button>
                ) : (
                  <div className="px-3 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] text-xs text-center text-[#8A8A8A]">
                    {profile.messageRestrictionReason || 'Messagerie restreinte par les paramètres de confidentialité.'}
                  </div>
                )}
              </div>

              {/* Safety actions */}
              <div className="flex items-center justify-center gap-5 pt-1">
                <button
                  type="button"
                  onClick={handleBlock}
                  disabled={busyAction}
                  className="min-h-[36px] px-2 text-xs text-[#8A8A8A] hover:text-red-600 inline-flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Bloquer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode((v) => !v)}
                  className="min-h-[36px] px-2 text-xs text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white inline-flex items-center gap-1.5"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Signaler</span>
                </button>
              </div>

              {reportMode && (
                <form
                  onSubmit={handleReport}
                  className="space-y-2.5 pt-3 border-t border-[#EAEAEA] dark:border-[#242424]"
                >
                  <input
                    type="text"
                    required
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    placeholder="Motif du signalement..."
                    className="w-full px-3 py-2.5 text-xs rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="w-full min-h-[40px] py-2 rounded-xl bg-red-600 text-white text-xs font-semibold"
                  >
                    Envoyer le signalement
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {showRequestModal && (
        <ConnectionRequestModal
          targetUser={profile}
          onClose={() => setShowRequestModal(false)}
          onSent={(res) => {
            const next: PublicUserSearchItem = {
              ...profile,
              ...res.connection,
            };
            setProfile(next);
            onProfileUpdated?.(next);
          }}
        />
      )}
    </div>
  );
}
