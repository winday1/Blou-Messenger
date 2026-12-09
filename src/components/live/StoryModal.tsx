import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  ImagePlus,
  Radio,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import { LiveService } from '../../services/live';
import type { LiveStory } from '../../types/blou';
import { Avatar } from '../Avatar';
import { LiveBadgeChip } from './LiveBadgeChip';

interface StoryComposerModalProps {
  onClose: () => void;
  onCreated: (story: LiveStory) => void;
}

export function StoryComposerModal({ onClose, onCreated }: StoryComposerModalProps) {
  const { user, t } = useBlou();
  const [mode, setMode] = useState<'media' | 'text'>('media');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [bgStyle, setBgStyle] = useState<'noir' | 'slate' | 'light'>('noir');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const isVideo = Boolean(file && file.type.startsWith('video/'));

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'media' && !file) {
      setError('Sélectionnez une photo ou une vidéo pour votre story.');
      return;
    }
    if (mode === 'text' && !caption.trim()) {
      setError('Saisissez un texte pour votre story.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await LiveService.createStory({
        file: mode === 'media' ? file : null,
        mediaType: mode === 'text' ? 'text' : isVideo ? 'video' : 'image',
        caption: caption.trim(),
        bgStyle,
      });
      onCreated(created);
    } catch (err: any) {
      setError(err?.message || 'Impossible de publier la story.');
    } finally {
      setSubmitting(false);
    }
  };

  const bgPreviewClass =
    bgStyle === 'light'
      ? 'bg-[#F5F5F5] text-[#080808]'
      : bgStyle === 'slate'
      ? 'bg-gradient-to-br from-[#262626] to-[#121212] text-white'
      : 'bg-[#080808] text-white';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#0D0D0D] border border-[#EAEAEA] dark:border-[#242424] overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-5 py-3.5 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              src={user?.avatarUrl}
              name={`${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'BLOU'}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">Publier une story</p>
              <p className="text-[11px] text-[#8A8A8A]">Visible pendant 24 h dans BLOU LIVE</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handlePublish} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F5F5F5] dark:bg-[#161616] border border-[#EAEAEA] dark:border-[#242424]">
            <button
              type="button"
              onClick={() => setMode('media')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'media'
                  ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                  : 'text-[#8A8A8A]'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Photo / Vidéo</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('text')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'text'
                  ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                  : 'text-[#8A8A8A]'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Texte</span>
            </button>
          </div>

          {mode === 'media' ? (
            previewUrl ? (
              <div className="relative aspect-[9/14] max-h-[320px] mx-auto w-full rounded-2xl overflow-hidden bg-[#080808] border border-[#EAEAEA] dark:border-[#242424]">
                {isVideo ? (
                  <video
                    src={previewUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt="Aperçu story"
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                  <label className="px-3 py-1.5 rounded-full bg-black/75 text-white text-[11px] font-semibold cursor-pointer">
                    Changer
                    <input
                      type="file"
                      accept="image/*,video/*"
                      onChange={(e) => setFile(e.target.files?.[0] || null)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center gap-2.5 h-52 rounded-2xl border border-dashed border-[#D4D4D4] dark:border-[#333333] bg-[#FAFAFA] dark:bg-[#121212] hover:border-[#080808] dark:hover:border-white cursor-pointer text-center px-6 transition-colors">
                <span className="w-11 h-11 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center">
                  <ImagePlus className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold">Ajouter une photo ou une courte vidéo</p>
                  <p className="text-[11px] text-[#8A8A8A] mt-0.5">Format portrait ou paysage · max 25 Mo</p>
                </div>
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
            )
          ) : (
            <div className="space-y-3">
              <div
                className={`h-48 rounded-2xl border border-[#EAEAEA] dark:border-[#242424] p-6 flex items-center justify-center text-center ${bgPreviewClass}`}
              >
                <p className="text-base font-semibold leading-snug break-words max-w-full">
                  {caption.trim() || 'Votre message apparaîtra ici…'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'noir', label: 'Noir' },
                    { id: 'slate', label: 'Graphite' },
                    { id: 'light', label: 'Clair' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setBgStyle(preset.id)}
                    className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold border transition-colors ${
                      bgStyle === preset.id
                        ? 'border-[#080808] dark:border-white bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                        : 'border-[#EAEAEA] dark:border-[#242424] text-[#8A8A8A]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Caption */}
          <div className="space-y-1">
            <label className="block text-xs font-medium text-[#8A8A8A]">
              {mode === 'text' ? 'Message de la story' : 'Légende (facultative)'}
            </label>
            <textarea
              rows={2}
              maxLength={280}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={mode === 'text' ? 'Partagez une info rapide avec vos abonnés…' : 'Ajoutez une légende…'}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold disabled:opacity-50"
          >
            {submitting ? t.common.loading : 'Publier la story'}
          </button>
        </form>
      </div>
    </div>
  );
}

interface StoryViewerModalProps {
  stories: LiveStory[];
  initialIndex: number;
  onClose: () => void;
  onStoryUpdated: (story: LiveStory) => void;
  onStoryDeleted: (storyId: string) => void;
  onOpenLive: (liveId: string) => void;
}

export function StoryViewerModal({
  stories,
  initialIndex,
  onClose,
  onStoryUpdated,
  onStoryDeleted,
  onOpenLive,
}: StoryViewerModalProps) {
  const { user, t } = useBlou();
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, stories.length - 1)));
  const [imgError, setImgError] = useState(false);

  const current = stories[index];

  useEffect(() => {
    setImgError(false);
  }, [current?.id]);

  // Mark viewed on open
  useEffect(() => {
    if (!current) return;
    if (!current.isViewed) {
      LiveService.viewStory(current.id)
        .then((res) => {
          onStoryUpdated({ ...current, isViewed: res.isViewed, viewCount: res.viewCount });
        })
        .catch(() => {});
    }
  }, [current?.id]);

  // Auto-advance every 7 seconds for non-video stories
  useEffect(() => {
    if (!current || current.mediaType === 'video') return;
    const timer = window.setTimeout(() => {
      if (index < stories.length - 1) {
        setIndex((i) => i + 1);
      } else {
        onClose();
      }
    }, 7000);
    return () => window.clearTimeout(timer);
  }, [index, stories.length, current?.id, current?.mediaType, onClose]);

  const userStories = useMemo(() => {
    if (!current) return [];
    return stories.filter((s) => s.userId === current.userId);
  }, [stories, current]);

  if (!current) return null;

  const authorName = current.author
    ? `${current.author.firstName} ${current.author.lastName}`.trim()
    : 'BLOU';
  const isOwner = user?.id === current.userId;

  const handleToggleLike = async () => {
    try {
      const res = await LiveService.likeStory(current.id);
      onStoryUpdated({ ...current, isLiked: res.isLiked, likesCount: res.likesCount });
    } catch {
      // ignore
    }
  };

  const handleDelete = async () => {
    try {
      await LiveService.deleteStory(current.id);
      onStoryDeleted(current.id);
      if (stories.length <= 1) {
        onClose();
      } else if (index >= stories.length - 1) {
        setIndex(Math.max(0, index - 1));
      }
    } catch {
      // ignore
    }
  };

  const relativeTime = (() => {
    const mins = Math.max(1, Math.floor((Date.now() - new Date(current.createdAt).getTime()) / 60000));
    if (mins < 60) return `${mins} min`;
    const hrs = Math.floor(mins / 60);
    return `${hrs} h`;
  })();

  const textBgClass =
    current.bgStyle === 'light'
      ? 'bg-[#F5F5F5] text-[#080808]'
      : current.bgStyle === 'slate'
      ? 'bg-gradient-to-br from-[#2A2A2A] via-[#181818] to-[#0B0B0B] text-white'
      : 'bg-[#080808] text-white';

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative w-full h-full sm:max-w-[440px] sm:max-h-[86dvh] sm:rounded-3xl overflow-hidden bg-[#080808] sm:border sm:border-white/15 flex flex-col">
        {/* Progress Bars */}
        <div className="absolute inset-x-0 top-0 z-20 pt-safe px-3 pt-3 space-y-2.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent pb-6">
          <div className="flex items-center gap-1">
            {userStories.map((s) => {
              const sIdx = stories.findIndex((item) => item.id === s.id);
              const done = sIdx < index;
              const active = s.id === current.id;
              return (
                <div key={s.id} className="h-0.5 flex-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className={`h-full bg-white transition-all ${
                      done ? 'w-full' : active ? 'w-full' : 'w-0'
                    }`}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar src={current.author?.avatarUrl} name={authorName} size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold truncate">{authorName}</p>
                  <LiveBadgeChip badge={current.authorBadge} variant="overlay" />
                </div>
                <p className="text-[10px] text-white/70 font-mono-tabular">
                  @{current.author?.username || 'blou'} · {relativeTime}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {current.activeLiveId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenLive(current.activeLiveId!);
                  }}
                  className="px-2.5 py-1.5 rounded-full bg-white text-[#080808] text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                  <span>LIVE</span>
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={handleDelete}
                  aria-label={t.common.delete}
                  className="w-9 h-9 rounded-full bg-black/45 border border-white/15 flex items-center justify-center hover:bg-black/75"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-full bg-black/45 border border-white/15 flex items-center justify-center hover:bg-black/75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Media Stage */}
        <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden">
          {current.mediaType === 'video' && current.mediaUrl && !imgError ? (
            <video
              src={current.mediaUrl}
              autoPlay
              playsInline
              controls
              onError={() => setImgError(true)}
              className="w-full h-full object-contain bg-black"
            />
          ) : current.mediaType === 'image' && current.mediaUrl && !imgError ? (
            <img
              src={current.mediaUrl}
              alt={current.caption || authorName}
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className={`w-full h-full flex flex-col items-center justify-center p-8 text-center ${textBgClass}`}>
              <Radio className="w-7 h-7 opacity-40 mb-3" />
              <p className="text-lg font-semibold leading-relaxed max-w-xs break-words">
                {current.caption || 'Story BLOU'}
              </p>
            </div>
          )}

          {/* Left/Right Navigation Areas */}
          {index > 0 && (
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              aria-label="Story précédente"
              className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 border border-white/15 flex items-center justify-center hover:bg-black/75"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          {index < stories.length - 1 && (
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(stories.length - 1, i + 1))}
              aria-label="Story suivante"
              className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/45 border border-white/15 flex items-center justify-center hover:bg-black/75"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Bottom Caption & Actions */}
        <div className="shrink-0 px-4 py-3.5 pb-safe bg-gradient-to-t from-black/90 via-black/60 to-transparent flex items-end justify-between gap-3">
          <div className="min-w-0 flex-1">
            {current.mediaType !== 'text' && current.caption && (
              <p className="text-xs text-white/95 leading-relaxed line-clamp-3">{current.caption}</p>
            )}
            <p className="text-[11px] text-white/60 font-mono-tabular inline-flex items-center gap-1 mt-1">
              <Eye className="w-3 h-3" />
              <span>{current.viewCount}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleLike}
            className={`min-h-[40px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 ${
              current.isLiked
                ? 'bg-white text-[#080808] border-white'
                : 'bg-black/50 text-white border-white/25 hover:bg-black/75'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${current.isLiked ? 'fill-current' : ''}`} />
            <span className="font-mono-tabular">{current.likesCount}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
