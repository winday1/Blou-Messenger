import { ArrowLeftRight, Check, Loader2, Send, X } from 'lucide-react';
import React, { useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { apiFetch } from '../services/api';
import type { ConnectionRelationInfo, ConnectionRequestItem, UserProfile } from '../types/blou';

interface ConnectionRequestModalProps {
  targetUser: UserProfile;
  onClose: () => void;
  onSent?: (payload: {
    request: ConnectionRequestItem;
    connection: {
      isContact: boolean;
      isMutualContact: boolean;
      canMessage: boolean;
      messageRestrictionReason: string | null;
      connection: ConnectionRelationInfo;
    };
  }) => void;
}

function BlouOfficialLogoWatermark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 1000"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 505 162 C 742 162 826 205 836 462 C 844 688 806 782 548 784 C 464 785 385 782 342 782 C 296 812 222 848 176 838 C 164 835 164 812 174 776 C 184 740 185 708 184 652 C 180 578 178 518 182 430 C 188 214 274 162 505 162 Z"
        stroke="currentColor"
        strokeWidth={60}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="500" cy="474" r="206" fill="currentColor" />
      <g className="text-white dark:text-[#080808]">
        <path
          d="M 358 424 Q 376 364 434 366"
          stroke="currentColor"
          strokeWidth={22}
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M 556 404 Q 608 403 656 426"
          stroke="currentColor"
          strokeWidth={18}
          strokeLinecap="round"
          fill="none"
        />
        <ellipse cx="424" cy="474" rx="19" ry="24" fill="currentColor" />
        <path
          d="M 548 478 Q 584 446 620 478"
          stroke="currentColor"
          strokeWidth={13}
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M 442 574 Q 504 610 556 562"
          stroke="currentColor"
          strokeWidth={12}
          strokeLinecap="round"
          fill="none"
        />
      </g>
    </svg>
  );
}

function PortraitWithWatermark({
  profile,
  side,
}: {
  profile: Pick<UserProfile, 'firstName' | 'lastName' | 'username' | 'avatarUrl'>;
  side: 'left' | 'right';
}) {
  const [imgErr, setImgErr] = useState(false);
  const fullName = `${profile.firstName} ${profile.lastName}`.trim();
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="flex flex-col items-center text-center min-w-0 flex-1">
      <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden bg-[#F5F5F5] dark:bg-[#191919] border border-[#E5E5E5] dark:border-[#2A2A2A] shadow-xs">
        {profile.avatarUrl && !imgErr ? (
          <img
            src={profile.avatarUrl}
            alt={fullName}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xl font-semibold tracking-tight text-[#080808] dark:text-white select-none">
            {initials || 'B'}
          </div>
        )}

        {/* Discreet corner watermark using official BLOU logo — preserves proportions & never covers faces */}
        <div
          className={`pointer-events-none absolute bottom-1.5 ${
            side === 'left' ? 'left-1.5' : 'right-1.5'
          } w-6 h-6 rounded-lg bg-white/75 dark:bg-[#080808]/70 backdrop-blur-[2px] flex items-center justify-center opacity-80`}
        >
          <BlouOfficialLogoWatermark className="w-4 h-4 text-[#080808] dark:text-white" />
        </div>
      </div>

      <p className="mt-2.5 text-sm font-semibold text-[#080808] dark:text-white truncate max-w-full px-1">
        {fullName}
      </p>
      <p className="text-[11px] font-mono-tabular text-[#8A8A8A] truncate max-w-full px-1">
        @{profile.username}
      </p>
    </div>
  );
}

export function ConnectionRequestModal({ targetUser, onClose, onSent }: ConnectionRequestModalProps) {
  const { user: currentUser, refreshConnectionRequests } = useBlou();
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!currentUser) return null;

  const handleConfirm = async () => {
    if (submitting || sent) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        request: ConnectionRequestItem;
        connection: {
          isContact: boolean;
          isMutualContact: boolean;
          canMessage: boolean;
          messageRestrictionReason: string | null;
          connection: ConnectionRelationInfo;
        };
      }>('/api/connections/requests', {
        method: 'POST',
        body: JSON.stringify({ recipientId: targetUser.id }),
      });
      setSent(true);
      refreshConnectionRequests().catch(() => {});
      onSent?.(res);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’envoyer la demande de connexion.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Demande de connexion BLOU"
      className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111111] border border-[#EAEAEA] dark:border-[#242424] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#EAEAEA] dark:border-[#242424]">
          <span className="text-sm font-semibold text-[#080808] dark:text-white">
            {sent ? 'Demande envoyée' : 'Demande de connexion'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Face-to-face portraits composition */}
          <div className="relative flex items-start justify-between gap-3 pt-1">
            <PortraitWithWatermark profile={currentUser} side="left" />

            <div className="shrink-0 flex flex-col items-center justify-center pt-9">
              <div className="w-9 h-9 rounded-full border border-[#EAEAEA] dark:border-[#2A2A2A] bg-[#FAFAFA] dark:bg-[#181818] flex items-center justify-center text-[#080808] dark:text-white">
                {sent ? <Check className="w-4 h-4" /> : <ArrowLeftRight className="w-4 h-4" />}
              </div>
            </div>

            <PortraitWithWatermark profile={targetUser} side="right" />
          </div>

          {sent ? (
            <div className="space-y-4 text-center">
              <div className="px-4 py-3 rounded-xl bg-[#F5F5F5] dark:bg-[#171717] border border-[#EAEAEA] dark:border-[#262626] space-y-1">
                <p className="text-sm font-semibold text-[#080808] dark:text-white">
                  Demande de connexion envoyée
                </p>
                <p className="text-xs text-[#8A8A8A]">
                  {targetUser.firstName} {targetUser.lastName} a reçu une notification et pourra accepter ou refuser votre demande.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold transition-opacity hover:opacity-90"
              >
                Fermer
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-center text-[#8A8A8A] leading-relaxed">
                Souhaitez-vous envoyer une demande de connexion à{' '}
                <span className="font-semibold text-[#080808] dark:text-white">
                  {targetUser.firstName} {targetUser.lastName}
                </span>{' '}
                ?
              </p>

              {error && (
                <p className="text-xs text-center text-red-600 dark:text-red-400 font-medium">
                  {error}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#2A2A2A] text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1B1B1B] transition-colors disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={submitting}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Envoi...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>Envoyer la demande</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
