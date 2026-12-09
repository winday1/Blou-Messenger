import { Mic, Pause, Play, RotateCcw } from 'lucide-react';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { resolveMediaUrl } from '../services/api';
import { Avatar } from './Avatar';

interface VoiceMessagePlayerProps {
  id: string;
  src: string;
  durationSec?: number | null;
  isMine: boolean;
  senderName: string;
  senderAvatar?: string | null;
}

// Single-active-player coordinator across the conversation/app
type VoicePlayListener = (activeId: string) => void;
const voicePlayListeners = new Set<VoicePlayListener>();

function broadcastVoicePlay(activeId: string) {
  voicePlayListeners.forEach((listener) => listener(activeId));
}

export function formatAudioTime(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) return '0:00';
  const total = Math.floor(rawSeconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatSpokenDuration(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) return '0 seconde';
  const total = Math.round(rawSeconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins > 0) {
    return `${mins} ${mins > 1 ? 'minutes' : 'minute'}${secs > 0 ? ` ${secs} secondes` : ''}`;
  }
  return `${secs} ${secs > 1 ? 'secondes' : 'seconde'}`;
}

function buildWaveformBars(seed: string, count = 24): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= (i + 1) * 37;
    hash = Math.imul(hash, 16777619);
    const normalized = ((hash >>> 0) % 100) / 100;
    const edgeFactor = Math.sin(((i + 1) / (count + 1)) * Math.PI);
    const heightPct = Math.round(24 + normalized * 56 * (0.55 + 0.45 * edgeFactor));
    bars.push(Math.min(100, Math.max(22, heightPct)));
  }
  return bars;
}

export function VoiceMessagePlayer({
  id,
  src,
  durationSec,
  isMine,
  senderName,
  senderAvatar,
}: VoiceMessagePlayerProps) {
  const reactId = useId();
  const playerId = `${id}-${reactId}`;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const resolvedSrc = useMemo(() => resolveMediaUrl(src), [src]);

  const fallbackDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : 0;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState(fallbackDuration);

  const waveformBars = useMemo(() => buildWaveformBars(id || resolvedSrc, 24), [id, resolvedSrc]);

  useEffect(() => {
    setHasError(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setHasEnded(false);
    setCurrentTime(0);
    setResolvedDuration(fallbackDuration);
  }, [resolvedSrc]);

  useEffect(() => {
    if (fallbackDuration > 0 && resolvedDuration <= 0) {
      setResolvedDuration(fallbackDuration);
    }
  }, [fallbackDuration, resolvedDuration]);

  // Ensure only one voice message plays at a time
  useEffect(() => {
    const onOtherPlay: VoicePlayListener = (activeId) => {
      if (activeId !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    };
    voicePlayListeners.add(onOtherPlay);
    return () => {
      voicePlayListeners.delete(onOtherPlay);
    };
  }, [playerId]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Synchronize smooth visual playback progress
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        setCurrentTime(audio.currentTime || 0);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setResolvedDuration(audio.duration);
        }
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying]);

  const effectiveDuration =
    resolvedDuration > 0 ? resolvedDuration : fallbackDuration > 0 ? fallbackDuration : 0;

  const progressRatio =
    hasEnded && effectiveDuration > 0
      ? 1
      : effectiveDuration > 0
      ? Math.min(1, Math.max(0, currentTime / effectiveDuration))
      : 0;
  const progressPct = Math.round(progressRatio * 100);

  const togglePlayPause = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || hasError) return;

    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    broadcastVoicePlay(playerId);

    if (hasEnded) {
      audio.currentTime = 0;
      setCurrentTime(0);
      setHasEnded(false);
    }

    try {
      await audio.play();
      setIsPlaying(true);
      setIsBuffering(false);
    } catch {
      setIsPlaying(false);
      setIsBuffering(false);
      setHasError(true);
    }
  }, [hasEnded, hasError, playerId]);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const audio = audioRef.current;
    const nextTime = Number(e.target.value);
    if (!audio || !Number.isFinite(nextTime)) return;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
    if (hasEnded && nextTime < effectiveDuration) {
      setHasEnded(false);
    }
  };

  const buttonLabel = isPlaying
    ? 'Mettre en pause'
    : hasEnded
    ? 'Réécouter'
    : 'Lire le message vocal';

  const statusText = hasError
    ? 'Audio indisponible'
    : isBuffering
    ? 'Chargement...'
    : isPlaying
    ? 'En lecture'
    : hasEnded
    ? 'Terminé'
    : currentTime > 0
    ? 'En pause'
    : '';

  const buttonClasses = isMine
    ? 'bg-white text-[#080808] hover:bg-white/90 focus-visible:outline-white'
    : 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] hover:opacity-90 focus-visible:outline-[#080808] dark:focus-visible:outline-white';

  const timeColorClass = isMine
    ? 'text-white/85'
    : 'text-[#525252] dark:text-[#B8B8B8]';

  const activeFgClass = isMine
    ? 'text-white'
    : 'text-[#080808] dark:text-white';

  const avatarNode = (
    <div className="relative shrink-0" aria-hidden="true">
      <Avatar src={senderAvatar} name={senderName} size="sm" />
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center border ${
          isMine
            ? 'bg-[#080808] text-white border-white/80'
            : 'bg-white dark:bg-[#161616] text-[#080808] dark:text-white border-[#EAEAEA] dark:border-[#303030]'
        }`}
      >
        <Mic className="w-2.5 h-2.5" />
      </span>
    </div>
  );

  const markerX = Math.min(98.2, Math.max(0, progressPct));

  return (
    <div
      role="group"
      aria-label={`Message vocal de ${senderName}, durée ${formatSpokenDuration(effectiveDuration)}`}
      className="w-full min-w-[180px] max-w-[260px] sm:max-w-[290px] flex items-center gap-2 select-none"
    >
      <audio
        ref={audioRef}
        src={resolvedSrc}
        preload="auto"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setResolvedDuration(d);
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setResolvedDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime || 0);
        }}
        onWaiting={() => {
          if (audioRef.current && !audioRef.current.paused) {
            setIsBuffering(true);
          }
        }}
        onPlaying={() => {
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onCanPlay={() => {
          setIsBuffering(false);
        }}
        onPause={() => {
          setIsBuffering(false);
          setIsPlaying(false);
        }}
        onEnded={(e) => {
          const finalTime = e.currentTarget.currentTime || 0;
          if (Number.isFinite(finalTime) && finalTime > 0) {
            setResolvedDuration((prev) => (prev > 0 ? Math.max(prev, finalTime) : finalTime));
          }
          setIsBuffering(false);
          setIsPlaying(false);
          setHasEnded(true);
          setCurrentTime(finalTime > 0 ? finalTime : effectiveDuration);
        }}
        onError={() => {
          setIsBuffering(false);
          setIsPlaying(false);
          setHasError(true);
        }}
      />

      {/* Received messages: sender avatar on the left */}
      {!isMine && avatarNode}

      {/* Play / Pause / Replay Button (44x44px minimum touch target) */}
      <button
        type="button"
        onClick={togglePlayPause}
        disabled={hasError}
        aria-label={buttonLabel}
        aria-pressed={isPlaying}
        title={buttonLabel}
        className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-45 ${buttonClasses}`}
      >
        {isPlaying ? (
          <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
        ) : hasEnded ? (
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Play className="w-4 h-4 fill-current translate-x-[1px]" aria-hidden="true" />
        )}
      </button>

      {/* Center Column: Waveform + Thin Seekable Progress Bar + Time & State Text */}
      <div className="flex-1 min-w-0 space-y-1">
        <div className="relative pt-0.5">
          {/* Compact Discrete SVG Waveform */}
          <svg
            aria-hidden="true"
            viewBox="0 0 96 20"
            preserveAspectRatio="none"
            className={`w-full h-4 block pointer-events-none ${activeFgClass}`}
          >
            {waveformBars.map((heightPct, idx) => {
              const barH = Math.max(4, (heightPct / 100) * 18);
              const barY = (20 - barH) / 2;
              const barX = idx * 4 + 0.8;
              const barProgress = (idx + 0.5) / waveformBars.length;
              const isPlayed = progressRatio >= barProgress;
              return (
                <rect
                  key={idx}
                  x={barX}
                  y={barY}
                  width="2.1"
                  height={barH}
                  rx="1.05"
                  className={`fill-current transition-opacity duration-150 motion-reduce:transition-none ${
                    isPlayed ? 'opacity-100' : 'opacity-30'
                  }`}
                />
              );
            })}
          </svg>

          {/* Thin Progress Line + Accessible Keyboard Seek Slider */}
          <div
            className={`relative mt-1 h-3 flex items-center rounded has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 ${
              isMine
                ? 'has-[input:focus-visible]:outline-white'
                : 'has-[input:focus-visible]:outline-[#080808] dark:has-[input:focus-visible]:outline-white'
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 100 8"
              preserveAspectRatio="none"
              className={`w-full h-2 block pointer-events-none ${activeFgClass}`}
            >
              <rect x="0" y="3" width="100" height="2" rx="1" className="fill-current opacity-20" />
              <rect x="0" y="3" width={progressPct} height="2" rx="1" className="fill-current opacity-100" />
              {/* Vertical position notch (non-color visual cue) */}
              <rect x={markerX} y="0.5" width="1.8" height="7" rx="0.9" className="fill-current opacity-100" />
            </svg>

            <input
              type="range"
              min={0}
              max={effectiveDuration > 0 ? effectiveDuration : 1}
              step={effectiveDuration > 20 ? 1 : 0.1}
              value={effectiveDuration > 0 ? Math.min(currentTime, effectiveDuration) : 0}
              disabled={effectiveDuration <= 0 || hasError}
              onChange={handleSeek}
              aria-label="Position de lecture du message vocal"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              aria-valuenow={Math.round(currentTime)}
              aria-valuetext={`${formatSpokenDuration(currentTime)} sur ${formatSpokenDuration(effectiveDuration)}`}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
            />
          </div>
        </div>

        {/* Time & Non-Color Playback State */}
        <div className={`flex items-center justify-between gap-2 text-[0.6875rem] font-mono-tabular leading-none ${timeColorClass}`}>
          <span className="whitespace-nowrap">
            {effectiveDuration > 0
              ? `${formatAudioTime(currentTime)} / ${formatAudioTime(effectiveDuration)}`
              : formatAudioTime(currentTime)}
          </span>
          {statusText && (
            <span className="text-[0.625rem] font-sans font-medium truncate">
              {statusText}
            </span>
          )}
          <span className="sr-only" aria-live="polite">
            {isPlaying
              ? `Lecture en cours : ${formatSpokenDuration(currentTime)} sur ${formatSpokenDuration(effectiveDuration)}`
              : hasEnded
              ? 'Message vocal terminé. Appuyez sur Réécouter.'
              : currentTime > 0
              ? `En pause à ${formatSpokenDuration(currentTime)} sur ${formatSpokenDuration(effectiveDuration)}`
              : `Durée totale : ${formatSpokenDuration(effectiveDuration)}`}
          </span>
        </div>
      </div>

      {/* Sent messages: sender avatar on the right */}
      {isMine && avatarNode}
    </div>
  );
}
