import { Eye, Lock, Radio, Users } from 'lucide-react';
import React from 'react';
import { useBlou } from '../../context/BlouContext';
import { formatLocalDate } from '../../data/countries';
import type { LiveSession } from '../../types/blou';
import { Avatar } from '../Avatar';

interface LiveCardProps {
  live: LiveSession;
  onOpen: (live: LiveSession) => void;
  rightAction?: React.ReactNode;
}

export function LiveCard({ live, onOpen, rightAction }: LiveCardProps) {
  const { t, language } = useBlou();
  const isActuallyLive = live.status === 'LIVE';
  const creatorName = live.creator
    ? `${live.creator.firstName} ${live.creator.lastName}`.trim()
    : 'Créateur BLOU';

  return (
    <article
      onClick={() => onOpen(live)}
      className="group cursor-pointer rounded-2xl border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white bg-white dark:bg-[#0E0E0E] overflow-hidden flex flex-col transition-colors"
    >
      {/* Cover / Visual Preview */}
      <div className="relative aspect-video w-full bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424] overflow-hidden shrink-0">
        {live.coverUrl ? (
          <img
            src={live.coverUrl}
            alt={live.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center bg-gradient-to-br from-[#F5F5F5] to-[#EAEAEA] dark:from-[#161616] dark:to-[#0C0C0C]">
            <Radio className="w-7 h-7 text-[#080808] dark:text-white opacity-70" />
            <span className="text-xs font-medium text-[#8A8A8A] line-clamp-1 max-w-full">
              {t.live.categories[live.category]}
            </span>
          </div>
        )}

        {/* Scrim for overlays */}
        <div className="absolute inset-x-0 top-0 p-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent">
          <div className="flex items-center gap-1.5">
            {isActuallyLive ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white text-[#080808] text-[10px] font-bold tracking-wider uppercase shadow-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                LIVE
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-black/75 text-white text-[10px] font-semibold tracking-wide">
                {t.live.statuses[live.status]}
              </span>
            )}
            {live.visibility === 'private' && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-medium">
                <Lock className="w-2.5 h-2.5" />
                {t.live.visibilityPrivate}
              </span>
            )}
          </div>

          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 text-white text-[11px] font-mono-tabular">
            <Eye className="w-3 h-3" />
            {live.viewerCount}
          </span>
        </div>

        {live.mode === 'guests' && (
          <div className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 text-white text-[10px] font-medium">
            <Users className="w-3 h-3" />
            <span>{t.live.modeGuests}</span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[11px] text-[#8A8A8A]">
            <span className="font-medium text-[#080808] dark:text-white truncate">
              {t.live.categories[live.category]}
            </span>
            {live.status === 'SCHEDULED' && live.scheduledFor && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular truncate">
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
              <p className="text-xs font-semibold text-[#080808] dark:text-white truncate">
                {creatorName}
              </p>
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
            <span className="text-xs font-mono-tabular text-[#8A8A8A] shrink-0">
              {live.viewerCount} {live.viewerCount <= 1 ? t.live.viewerSingular : t.live.viewers}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
