import { Award, Check, Crown, Sparkles, Star } from 'lucide-react';
import React from 'react';
import type { LiveUserBadge } from '../../types/blou';

interface LiveBadgeChipProps {
  badge?: LiveUserBadge | null;
  variant?: 'surface' | 'overlay' | 'inverted';
  showPoints?: boolean;
  showVerified?: boolean;
}

export function LiveBadgeChip({
  badge,
  variant = 'surface',
  showPoints = false,
  showVerified = true,
}: LiveBadgeChipProps) {
  if (!badge) return null;

  const TierIcon =
    badge.tier === 'elite'
      ? Crown
      : badge.tier === 'creator'
      ? Award
      : badge.tier === 'rising'
      ? Sparkles
      : Star;

  const baseStyle =
    variant === 'overlay'
      ? 'bg-white/15 backdrop-blur-md text-white border border-white/20'
      : variant === 'inverted'
      ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] border border-transparent'
      : 'bg-[#F5F5F5] dark:bg-[#1C1C1C] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#2A2A2A]';

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-semibold leading-none ${baseStyle}`}
      >
        <TierIcon className="w-2.5 h-2.5 shrink-0 fill-current" />
        <span>{showPoints ? badge.points : badge.level}</span>
      </span>

      {showVerified && badge.isVerifiedCreator && (
        <span
          title="Créateur vérifié"
          className={`w-3.5 h-3.5 rounded-full inline-flex items-center justify-center shrink-0 ${
            variant === 'overlay'
              ? 'bg-white text-[#080808]'
              : 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
          }`}
        >
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </span>
      )}
    </span>
  );
}
