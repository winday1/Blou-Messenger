import { Check, Clock, Copy, Flag, MapPin, MessageSquare, QrCode, ShieldAlert, UserCheck, UserPlus, X } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { getCountryByIso } from '../data/countries';
import { apiFetch } from '../services/api';
import type { PublicUserSearchItem } from '../types/blou';
import { Avatar } from './Avatar';
import { ConnectionRequestModal } from './ConnectionRequestModal';

export function BlouIdModal({ username, onClose }: { username: string; onClose: () => void }) {
  const { user: currentUser, t, openDirectChat, refreshConnectionRequests, wsSignalListeners } = useBlou();
  const [profile, setProfile] = useState<PublicUserSearchItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedBlouId, setCopiedBlouId] = useState(false);
  const [reportMode, setReportMode] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [showConnectPreview, setShowConnectPreview] = useState(false);
  const [busyConn, setBusyConn] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<{ user: PublicUserSearchItem }>(`/api/users/by-username/${encodeURIComponent(username)}`)
      .then(async (res) => {
        if (!active) return;
        setProfile(res.user);
        const shareUrl = `${window.location.origin}/?blou_id=${encodeURIComponent(res.user.username)}`;
        const qr = await QRCode.toDataURL(shareUrl, { width: 220, margin: 1 });
        if (active) setQrDataUrl(qr);
      })
      .catch((err) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [username]);

  useEffect(() => {
    const listener = (event: string, payload: any) => {
      if (
        profile &&
        ((event === 'connection:updated' && payload?.peerId === profile.id) ||
          (event === 'connection:request' && payload?.senderId === profile.id))
      ) {
        apiFetch<{ user: PublicUserSearchItem }>(`/api/users/by-username/${encodeURIComponent(profile.username)}`)
          .then((res) => setProfile(res.user))
          .catch(() => {});
      }
    };
    wsSignalListeners.current.add(listener);
    return () => {
      wsSignalListeners.current.delete(listener);
    };
  }, [profile?.id, profile?.username, wsSignalListeners]);

  const handleRespondConnection = async (action: 'accept' | 'decline') => {
    if (!profile?.connection?.id || busyConn) return;
    setBusyConn(true);
    setError(null);
    try {
      const res = await apiFetch<{
        connection: {
          isContact: boolean;
          isMutualContact: boolean;
          canMessage: boolean;
          messageRestrictionReason: string | null;
          connection: PublicUserSearchItem['connection'];
        };
      }>(`/api/connections/requests/${encodeURIComponent(profile.connection.id)}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setProfile({ ...profile, ...res.connection });
      setActionMsg(action === 'accept' ? 'Connexion acceptée.' : 'Demande refusée.');
      refreshConnectionRequests().catch(() => {});
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyConn(false);
    }
  };

  const handleCancelConnection = async () => {
    if (!profile?.connection?.id || busyConn) return;
    setBusyConn(true);
    setError(null);
    try {
      const res = await apiFetch<{
        connection: {
          isContact: boolean;
          isMutualContact: boolean;
          canMessage: boolean;
          messageRestrictionReason: string | null;
          connection: PublicUserSearchItem['connection'];
        };
      }>(`/api/connections/requests/${encodeURIComponent(profile.connection.id)}/cancel`, {
        method: 'POST',
      });
      setProfile({ ...profile, ...res.connection });
      setActionMsg('Demande de connexion annulée.');
      refreshConnectionRequests().catch(() => {});
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusyConn(false);
    }
  };

  const handleSendMessage = async () => {
    if (!profile) return;
    try {
      await openDirectChat(profile.id);
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleBlock = async () => {
    if (!profile) return;
    await apiFetch('/api/blocked', {
      method: 'POST',
      body: JSON.stringify({ userId: profile.id }),
    });
    setActionMsg('Utilisateur bloqué.');
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !reportReason.trim()) return;
    await apiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({ reportedUserId: profile.id, reason: reportReason }),
    });
    setReportMode(false);
    setReportReason('');
    setActionMsg('Signalement enregistré.');
  };

  const shareLink = profile ? `${window.location.origin}/?blou_id=${encodeURIComponent(profile.username)}` : '';
  const country = getCountryByIso(profile?.countryCode);
  const isMe = profile?.id === currentUser?.id;
  const connStatus = profile?.connection?.status || (profile?.isMutualContact ? 'accepted' : 'none');
  const connDirection = profile?.connection?.direction || null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111111] border border-[#EAEAEA] dark:border-[#242424] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#EAEAEA] dark:border-[#242424]">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <QrCode className="w-4 h-4" />
              <span>BLOU ID</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.common.close}
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 max-h-[82dvh] overflow-y-auto">
            {loading && <p className="text-sm text-[#8A8A8A] text-center py-8">{t.common.loading}</p>}
            {error && <p className="text-sm text-red-600 dark:text-red-400 text-center py-4">{error}</p>}

            {profile && !loading && (
              <div className="space-y-5">
                <div className="flex flex-col items-center text-center space-y-2.5">
                  <Avatar
                    src={profile.avatarUrl}
                    name={`${profile.firstName} ${profile.lastName}`}
                    size="xl"
                    isOnline={profile.isOnline}
                  />
                  <div>
                    <h2 className="text-lg font-semibold">
                      {profile.firstName} {profile.lastName}
                    </h2>
                    <p className="text-sm font-mono-tabular text-[#8A8A8A]">@{profile.username}</p>
                    {!isMe && profile.blouId && (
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
                          className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-md text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] transition-colors"
                        >
                          {copiedBlouId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        {copiedBlouId && (
                          <span className="text-[11px] text-[#8A8A8A]">Copié</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-center gap-2 text-xs text-[#8A8A8A]">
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
                  </div>

                  {profile.bio && (
                    <p className="text-sm text-[#080808] dark:text-neutral-200 max-w-xs leading-relaxed">
                      {profile.bio}
                    </p>
                  )}
                </div>

                {qrDataUrl && (
                  <div className="flex flex-col items-center p-4 rounded-xl bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] space-y-3">
                    {isMe && profile.blouId && (
                      <div className="w-full flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E5E5] dark:border-[#262626]">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold tracking-wide text-[#8A8A8A]">MON BLOU ID</p>
                          <p className="text-sm font-mono-tabular font-semibold tracking-wider text-[#080808] dark:text-white select-all truncate">
                            {profile.blouId}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(profile.blouId || '');
                            setCopiedBlouId(true);
                            window.setTimeout(() => setCopiedBlouId(false), 1800);
                          }}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-md bg-white dark:bg-[#0E0E0E] border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 shrink-0 hover:border-[#080808] dark:hover:border-white transition-colors"
                        >
                          {copiedBlouId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedBlouId ? t.common.copied : t.common.copy}</span>
                        </button>
                      </div>
                    )}
                    <img src={qrDataUrl} alt={`QR Code @${profile.username}`} className="w-44 h-44 rounded-lg bg-white p-2" />
                    <div className="flex items-center gap-2 w-full">
                      <input
                        type="text"
                        readOnly
                        value={shareLink}
                        className="flex-1 text-xs font-mono-tabular bg-white dark:bg-[#0E0E0E] border border-[#EAEAEA] dark:border-[#242424] rounded-md px-2.5 py-1.5 text-[#8A8A8A]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(shareLink);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1800);
                        }}
                        className="px-3 py-1.5 rounded-md bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copied ? t.common.copied : t.common.copy}</span>
                      </button>
                    </div>
                  </div>
                )}

                {actionMsg && (
                  <p className="text-xs text-center text-[#8A8A8A] font-medium">{actionMsg}</p>
                )}

                {!isMe && (
                  <div className="space-y-3">
                    {connStatus === 'pending' && connDirection === 'incoming' ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleRespondConnection('decline')}
                          disabled={busyConn}
                          className="py-2.5 px-3 rounded-lg border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C]"
                        >
                          <X className="w-4 h-4" />
                          <span>Refuser</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondConnection('accept')}
                          disabled={busyConn}
                          className="py-2.5 px-3 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>Accepter</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        {connStatus === 'accepted' ? (
                          <div className="py-2.5 px-3 rounded-lg border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs font-semibold flex items-center justify-center gap-1.5 text-[#080808] dark:text-white">
                            <UserCheck className="w-4 h-4" />
                            <span>Connecté</span>
                          </div>
                        ) : connStatus === 'pending' && connDirection === 'outgoing' ? (
                          <button
                            type="button"
                            onClick={handleCancelConnection}
                            disabled={busyConn}
                            className="py-2.5 px-3 rounded-lg border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C]"
                          >
                            <Clock className="w-4 h-4" />
                            <span>Annuler demande</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowConnectPreview(true)}
                            className="py-2.5 px-3 rounded-lg border border-[#EAEAEA] dark:border-[#2A2A2A] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C]"
                          >
                            <UserPlus className="w-4 h-4" />
                            <span>Se connecter</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleSendMessage}
                          disabled={profile.canMessage === false}
                          className="py-2.5 px-3 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                        >
                          <MessageSquare className="w-4 h-4" />
                          <span>{t.common.sendMessage}</span>
                        </button>
                      </div>
                    )}

                    {profile.canMessage === false && profile.messageRestrictionReason && (
                      <p className="text-[11px] text-center text-[#8A8A8A]">
                        {profile.messageRestrictionReason}
                      </p>
                    )}

                    <div className="flex items-center justify-center gap-4 pt-1">
                      <button
                        type="button"
                        onClick={handleBlock}
                        className="text-xs text-[#8A8A8A] hover:text-red-600 inline-flex items-center gap-1"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Bloquer</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportMode(!reportMode)}
                        className="text-xs text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white inline-flex items-center gap-1"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>Signaler</span>
                      </button>
                    </div>

                    {reportMode && (
                      <form onSubmit={handleReport} className="space-y-2 pt-2 border-t border-[#EAEAEA] dark:border-[#242424]">
                        <input
                          type="text"
                          required
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value)}
                          placeholder="Motif du signalement..."
                          className="w-full px-3 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                        />
                        <button
                          type="submit"
                          className="w-full py-2 rounded-lg bg-red-600 text-white text-xs font-semibold"
                        >
                          Envoyer le signalement
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {showConnectPreview && profile && (
        <ConnectionRequestModal
          targetUser={profile}
          onClose={() => setShowConnectPreview(false)}
          onSent={(res) => {
            setProfile({ ...profile, ...res.connection });
            setActionMsg('Demande de connexion envoyée.');
          }}
        />
      )}
    </>
  );
}
