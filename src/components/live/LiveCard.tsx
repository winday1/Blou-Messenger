import { Calendar, Eye, Lock, Radio, Users } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import { formatLocalDate } from '../../data/countries';
import type { LiveSession } from '../../types/blou';
import { Avatar } from '../Avatar';
import { LiveBadgeChip } from './LiveBadgeChip';

interface LiveCardProps {
  live: LiveSession;
  onOpen: (live: LiveSession) => void;
  rightAction?: React.ReactNode;
  variant?: 'landscape' | 'portrait';
}

export function LiveCard({ live, onOpen, rightAction, variant = 'landscape' }: LiveCardProps) {
  const { t, language } = useBlou();
  const [coverError, setCoverError] = useState(false);

  useEffect(() => {
    setCoverError(false);
  }, [live.coverUrl]);

  const isActuallyLive = live.status === 'LIVE';
  const creatorName = live.creator
    ? `${live.creator.firstName} ${live.creator.lastName}`.trim()
    : 'Créateur BLOU';

  if (variant === 'portrait') {
    return (
      <article
        onClick={() => onOpen(live)}
        className="group cursor-pointer relative aspect-[3/4] w-[164px] sm:w-[186px] shrink-0 rounded-2xl overflow-hidden border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-[#111111] transition-colors"
      >
        {live.coverUrl && !coverError ? (
          <img
            src={live.coverUrl}
            alt={live.title}
            referrerPolicy="no-referrer"
            onError={() => setCoverError(true)}
            className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#1E1E1E] via-[#121212] to-[#080808] flex flex-col items-center justify-center p-4 text-center">
            <Avatar src={live.creator?.avatarUrl} name={creatorName} size="lg" />
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/45" />

        <div className="relative z-10 h-full p-3 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1.5">
            {isActuallyLive ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-[#080808] text-[10px] font-bold uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                LIVE
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-black/70 text-white text-[10px] font-semibold">
                {t.live.statuses[live.status]}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-mono-tabular">
              <Eye className="w-2.5 h-2.5" />
              {live.viewerCount}
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-white line-clamp-2 leading-snug">{live.title}</p>
            <div className="flex items-center gap-2 min-w-0">
              <Avatar src={live.creator?.avatarUrl} name={creatorName} size="xs" isOnline={live.creator?.isOnline} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-[11px] font-medium text-white truncate">{creatorName}</p>
                  <LiveBadgeChip badge={live.creatorBadge} variant="overlay" showVerified={false} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      onClick={() => onOpen(live)}
      className="group cursor-pointer rounded-2xl border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-white dark:bg-[#0E0E0E] overflow-hidden flex flex-col transition-colors"
    >
      {/* Cover / Visual Preview */}
      <div className="relative aspect-video w-full bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424] overflow-hidden shrink-0">
        {live.coverUrl && !coverError ? (
          <img
            src={live.coverUrl}
            alt={live.title}
            referrerPolicy="no-referrer"
            onError={() => setCoverError(true)}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center bg-gradient-to-br from-[#F5F5F5] to-[#E6E6E6] dark:from-[#181818] dark:to-[#0C0C0C]">
            <Avatar src={live.creator?.avatarUrl} name={creatorName} size="md" />
            <span className="text-[11px] font-medium text-[#8A8A8A] inline-flex items-center gap-1">
              <Radio className="w-3 h-3" />
              {t.live.categories[live.category]}
            </span>
          </div>
        )}

        {/* Scrim & Status Overlays */}
        <div className="absolute inset-x-0 top-0 p-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent">
          <div className="flex items-center gap-1.5">
            {isActuallyLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-[#080808] text-[10px] font-bold tracking-wider uppercase shadow-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                LIVE
              </span>
            ) : (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-semibold tracking-wide">
                {t.live.statuses[live.status]}
              </span>
            )}
            {live.visibility === 'private' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-white text-[10px] font-medium">
                <Lock className="w-2.5 h-2.5" />
                {t.live.visibilityPrivate}
              </span>
            )}
          </div>

          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 text-white text-[11px] font-mono-tabular">
            <Eye className="w-3 h-3" />
            {live.viewerCount}
          </span>
        </div>

        {live.mode === 'guests' && (
          <div className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-medium">
            <Users className="w-3 h-3" />
            <span>{t.live.modeGuests}</span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[#8A8A8A]">
            <span className="font-semibold text-[#080808] dark:text-white truncate">
              {t.live.categories[live.category]}
            </span>
            {live.status === 'SCHEDULED' && live.scheduledFor && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono-tabular truncate">
                  <Calendar className="w-3 h-3 shrink-0" />
                  {formatLocalDate(live.scheduledFor, language)}
                </span>
              </>
            )}
          </div>

          <h3 className="text-sm font-semibold text-[#080808] dark:text-white line-clamp-2 leading-snug">
            {live.title}
          </h3>
        </div>

        <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              src={live.creator?.avatarUrl}
              name={creatorName}
              size="sm"
              isOnline={live.creator?.isOnline}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-semibold text-[#080808] dark:text-white truncate">
                  {creatorName}
                </p>
                <LiveBadgeChip badge={live.creatorBadge} showVerified />
              </div>
              <p className="text-[11px] text-[#8A8A8A] font-mono-tabular truncate">
                @{live.creator?.username || 'blou'}
              </p>
            </div>
          </div>

          {rightAction ? (
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              {rightAction}
            </div>
          ) : (
            <span className="text-[11px] font-mono-tabular text-[#8A8A8A] shrink-0">
              {live.viewerCount} {live.viewerCount <= 1 ? t.live.viewerSingular : t.live.viewers}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
