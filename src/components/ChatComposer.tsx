import {
  Camera,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatAudioTime } from './VoiceMessagePlayer';

export interface VoicePreviewData {
  blob: Blob;
  mimeType: string;
  ext: string;
  durationSec: number;
  objectUrl: string;
}

interface ChatComposerProps {
  draft: string;
  placeholder: string;
  sendLabel: string;
  isDirectChat: boolean;
  disabled?: boolean;
  recording: boolean;
  recordSec: number;
  waveformLevels?: number[];
  voicePreview: VoicePreviewData | null;
  uploadingVoice: boolean;
  uploadingMedia: boolean;
  onDraftChange: (value: string) => void;
  onInputFocus: () => void;
  onInputBlur: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onSelectFile: (file: File) => void;
  onOpenCamera: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onCancelRecording: () => void;
  onSendVoicePreview: () => void;
  onCancelVoicePreview: () => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const EMOJI_GROUPS: Array<{ id: string; label: string; emojis: string[] }> = [
  {
    id: 'faces',
    label: 'Expressions',
    emojis: [
      '😀', '😂', '🥹', '😊', '😍', '🥰',
      '😘', '😎', '🤩', '🥳', '🤔', '😅',
      '😭', '🙏', '👏', '🔥', '❤️', '✨',
    ],
  },
  {
    id: 'gestures',
    label: 'Gestes',
    emojis: [
      '👍', '👎', '👌', '✌️', '🤝', '🙌',
      '💪', '🫶', '🫡', '👋', '🤙', '☝️',
      '🎉', '💯', '✅', '⚡', '👀', '💬',
    ],
  },
  {
    id: 'objects',
    label: 'Quotidien',
    emojis: [
      '☕', '🍽️', '🎧', '📸', '📍', '🏠',
      '🚗', '✈️', '📅', '⏰', '📌', '📝',
      '💡', '🔒', '🎁', '⭐', '🌙', '☀️',
    ],
  },
];

const MAX_TEXTAREA_HEIGHT = 120;

export function ChatComposer({
  draft,
  placeholder,
  sendLabel,
  isDirectChat,
  disabled = false,
  recording,
  recordSec,
  waveformLevels,
  voicePreview,
  uploadingVoice,
  uploadingMedia,
  onDraftChange,
  onInputFocus,
  onInputBlur,
  onSubmit,
  onSelectFile,
  onOpenCamera,
  onStartRecording,
  onStopRecording,
  onCancelRecording,
  onSendVoicePreview,
  onCancelVoicePreview,
  textareaRef: externalTextareaRef,
}: ChatComposerProps) {
  const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalTextareaRef ?? internalTextareaRef;

  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);
  const emojiBtnRef = useRef<HTMLButtonElement | null>(null);

  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const docsInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [emojiMenuOpen, setEmojiMenuOpen] = useState(false);
  const [activeEmojiGroup, setActiveEmojiGroup] = useState<string>('faces');
  const [isOverflowing, setIsOverflowing] = useState(false);

  // Voice preview audio state
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewRafRef = useRef<number | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewEnded, setPreviewEnded] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);

  const hasText = draft.trim().length > 0;
  const isBusy = uploadingVoice || uploadingMedia;

  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (!draft) {
      el.style.height = 'auto';
      setIsOverflowing(false);
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${nextHeight}px`;
    setIsOverflowing(el.scrollHeight > MAX_TEXTAREA_HEIGHT);
  }, [draft, textareaRef]);

  useEffect(() => {
    syncTextareaHeight();
  }, [syncTextareaHeight]);

  // Close menus on outside click or Escape
  useEffect(() => {
    if (!attachMenuOpen && !emojiMenuOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (composerRootRef.current && !composerRootRef.current.contains(e.target as Node)) {
        setAttachMenuOpen(false);
        setEmojiMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (attachMenuOpen) {
          setAttachMenuOpen(false);
          attachBtnRef.current?.focus();
        }
        if (emojiMenuOpen) {
          setEmojiMenuOpen(false);
          emojiBtnRef.current?.focus();
        }
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [attachMenuOpen, emojiMenuOpen]);

  // Close popovers when switching into recording or preview mode
  useEffect(() => {
    if (recording || voicePreview) {
      setAttachMenuOpen(false);
      setEmojiMenuOpen(false);
    }
  }, [recording, voicePreview]);

  // Sync voice preview player state on new preview
  useEffect(() => {
    setPreviewPlaying(false);
    setPreviewEnded(false);
    setPreviewTime(0);
    setPreviewDuration(voicePreview?.durationSec || 0);
    if (previewRafRef.current !== null) {
      cancelAnimationFrame(previewRafRef.current);
      previewRafRef.current = null;
    }
  }, [voicePreview]);

  useEffect(() => {
    if (!previewPlaying) {
      if (previewRafRef.current !== null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      return;
    }
    const tick = () => {
      const audio = previewAudioRef.current;
      if (audio && !audio.paused) {
        setPreviewTime(audio.currentTime || 0);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setPreviewDuration(audio.duration);
        }
        previewRafRef.current = requestAnimationFrame(tick);
      }
    };
    previewRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (previewRafRef.current !== null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
    };
  }, [previewPlaying]);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onSelectFile(file);
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      onDraftChange(`${draft}${emoji}`);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const nextValue = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    onDraftChange(nextValue);

    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      const caret = start + emoji.length;
      target.setSelectionRange(caret, caret);
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (draft.trim() && !disabled && !isBusy) {
        onSubmit(e as unknown as React.FormEvent);
      }
    }
  };

  const togglePreviewPlayback = async () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      setPreviewPlaying(false);
      return;
    }
    if (previewEnded) {
      audio.currentTime = 0;
      setPreviewTime(0);
      setPreviewEnded(false);
    }
    try {
      await audio.play();
      setPreviewPlaying(true);
    } catch {
      setPreviewPlaying(false);
    }
  };

  const handlePreviewSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const audio = previewAudioRef.current;
    const nextTime = Number(e.target.value);
    if (!audio || !Number.isFinite(nextTime)) return;
    audio.currentTime = nextTime;
    setPreviewTime(nextTime);
    if (previewEnded && nextTime < effectivePreviewDuration) {
      setPreviewEnded(false);
    }
  };

  const effectivePreviewDuration =
    previewDuration > 0 ? previewDuration : voicePreview?.durationSec || 0;
  const previewProgressPct =
    previewEnded && effectivePreviewDuration > 0
      ? 100
      : effectivePreviewDuration > 0
        ? Math.min(100, Math.max(0, Math.round((previewTime / effectivePreviewDuration) * 100)))
        : 0;
  const currentEmojiList = EMOJI_GROUPS.find((g) => g.id === activeEmojiGroup)?.emojis || EMOJI_GROUPS[0].emojis;

  const focusRingClass =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#080808] dark:focus-visible:outline-white';

  return (
    <div
      ref={composerRootRef}
      className={`relative shrink-0 w-full max-w-full border-t border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] px-2 sm:px-3 pt-2 ${
        isDirectChat
          ? 'pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]'
          : 'pb-2 md:pb-2.5'
      }`}
    >
      {/* Hidden native inputs for Attachments Menu */}
      <input
        ref={photosInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileInput}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={docsInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.rtf,application/pdf"
        onChange={handleFileInput}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />
      <input
        ref={filesInputRef}
        type="file"
        accept="*/*"
        onChange={handleFileInput}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* COMPACT ATTACHMENTS POPOVER MENU */}
      {attachMenuOpen && (
        <div
          role="menu"
          aria-label="Pièces jointes"
          className="absolute bottom-full left-2 sm:left-3 mb-2 w-52 max-w-[calc(100vw-16px)] rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#111111] shadow-lg py-1.5 z-30 origin-bottom-left transition-all duration-150 motion-reduce:transition-none"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenuOpen(false);
              photosInputRef.current?.click();
            }}
            className={`w-full min-h-[44px] px-3 flex items-center gap-3 text-left text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] transition-colors ${focusRingClass}`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#F5F5F5] dark:bg-[#1C1C1C] border border-[#EAEAEA] dark:border-[#2A2A2A] flex items-center justify-center shrink-0">
              <ImageIcon className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="truncate">Photos</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenuOpen(false);
              onOpenCamera();
            }}
            className={`w-full min-h-[44px] px-3 flex items-center gap-3 text-left text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] transition-colors ${focusRingClass}`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#F5F5F5] dark:bg-[#1C1C1C] border border-[#EAEAEA] dark:border-[#2A2A2A] flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="truncate">Appareil photo</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenuOpen(false);
              docsInputRef.current?.click();
            }}
            className={`w-full min-h-[44px] px-3 flex items-center gap-3 text-left text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] transition-colors ${focusRingClass}`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#F5F5F5] dark:bg-[#1C1C1C] border border-[#EAEAEA] dark:border-[#2A2A2A] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="truncate">Documents</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAttachMenuOpen(false);
              filesInputRef.current?.click();
            }}
            className={`w-full min-h-[44px] px-3 flex items-center gap-3 text-left text-sm font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] transition-colors ${focusRingClass}`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#F5F5F5] dark:bg-[#1C1C1C] border border-[#EAEAEA] dark:border-[#2A2A2A] flex items-center justify-center shrink-0">
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="truncate">Fichiers</span>
          </button>
        </div>
      )}

      {/* DISCRETE MONOCHROME EMOJI PICKER */}
      {emojiMenuOpen && (
        <div
          role="dialog"
          aria-label="Sélecteur d'emojis"
          className="absolute bottom-full left-2 sm:left-3 mb-2 w-[294px] max-w-[calc(100vw-16px)] rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#111111] shadow-lg p-1.5 z-30 origin-bottom-left transition-all duration-150 motion-reduce:transition-none"
        >
          <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-[#EAEAEA] dark:border-[#242424]">
            <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto">
              {EMOJI_GROUPS.map((group) => {
                const active = group.id === activeEmojiGroup;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => setActiveEmojiGroup(group.id)}
                    className={`min-h-[44px] px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${focusRingClass} ${
                      active
                        ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                        : 'text-[#666666] dark:text-[#A3A3A3] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A]'
                    }`}
                  >
                    {group.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setEmojiMenuOpen(false);
                emojiBtnRef.current?.focus();
              }}
              aria-label="Fermer le sélecteur d'emojis"
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#666666] dark:text-[#A3A3A3] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] shrink-0 ${focusRingClass}`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-6 gap-0.5 pt-1.5">
            {currentEmojiList.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => insertEmoji(emoji)}
                aria-label={`Insérer ${emoji}`}
                className={`min-w-[44px] min-h-[44px] w-full flex items-center justify-center rounded-lg text-lg hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] active:scale-95 transition-transform motion-reduce:transition-none motion-reduce:active:scale-100 ${focusRingClass}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* MODE 1: ACTIVE VOICE RECORDING BAR */}
      {recording ? (
        <div
          role="region"
          aria-label="Enregistrement vocal en cours"
          className="w-full min-w-0 flex items-center gap-2 min-h-[44px]"
        >
          <button
            type="button"
            onClick={onCancelRecording}
            aria-label="Annuler l'enregistrement vocal"
            title="Annuler"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] text-[#080808] dark:text-white hover:bg-[#EAEAEA] dark:hover:bg-[#1F1F1F] flex items-center justify-center shrink-0 transition-colors ${focusRingClass}`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>

          <div
            role="status"
            aria-live="polite"
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-full bg-[#080808] dark:bg-white shrink-0 animate-pulse motion-reduce:animate-none"
              />
              <span className="text-xs font-medium text-[#080808] dark:text-white truncate">
                Enregistrement
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-0.5 h-5 px-1" aria-hidden="true">
                {(waveformLevels && waveformLevels.length > 0 ? waveformLevels.slice(0, 12) : [30, 60, 40, 80, 50, 70, 40, 60, 50, 70, 40, 60]).map((h, i) => (
                  <span
                    key={i}
                    style={{ height: `${Math.max(15, Math.min(100, h))}%` }}
                    className="w-1 rounded-full bg-[#080808] dark:bg-white transition-all duration-75 motion-reduce:transition-none"
                  />
                ))}
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#080808] dark:text-white">
                {formatAudioTime(recordSec)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onStopRecording}
            aria-label="Arrêter et prévisualiser le message vocal"
            title="Arrêter et écouter"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] hover:opacity-90 flex items-center justify-center shrink-0 transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${focusRingClass}`}
          >
            <Square className="w-4 h-4 fill-current" aria-hidden="true" />
          </button>
        </div>
      ) : voicePreview ? (
        /* MODE 2: VOICE PREVIEW BEFORE SENDING */
        <div
          role="region"
          aria-label="Prévisualisation du message vocal"
          className="w-full min-w-0 flex items-center gap-1.5 min-h-[44px]"
        >
          <audio
            ref={previewAudioRef}
            src={voicePreview.objectUrl}
            preload="auto"
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setPreviewDuration(d);
            }}
            onTimeUpdate={(e) => {
              setPreviewTime(e.currentTarget.currentTime || 0);
            }}
            onPause={() => setPreviewPlaying(false)}
            onEnded={() => {
              setPreviewPlaying(false);
              setPreviewEnded(true);
              setPreviewTime(effectivePreviewDuration);
            }}
          />

          <button
            type="button"
            onClick={onCancelVoicePreview}
            disabled={uploadingVoice}
            aria-label="Supprimer l'enregistrement vocal"
            title="Supprimer"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] text-[#080808] dark:text-white hover:bg-[#EAEAEA] dark:hover:bg-[#1F1F1F] flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors ${focusRingClass}`}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex-1 min-w-0 min-h-[44px] px-2 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center gap-2">
            <button
              type="button"
              onClick={togglePreviewPlayback}
              disabled={uploadingVoice}
              aria-label={
                previewPlaying
                  ? "Mettre en pause l'aperçu vocal"
                  : previewEnded
                    ? "Réécouter l'aperçu vocal"
                    : "Écouter l'aperçu vocal"
              }
              className={`min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-lg text-[#080808] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 shrink-0 ${focusRingClass}`}
            >
              {previewPlaying ? (
                <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
              ) : previewEnded ? (
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4 fill-current translate-x-[1px]" aria-hidden="true" />
              )}
            </button>

            <div className="flex-1 min-w-0 flex flex-col justify-center gap-1 pr-1">
              <div className="relative h-3 flex items-center text-[#080808] dark:text-white">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 8"
                  preserveAspectRatio="none"
                  className="w-full h-2 block pointer-events-none"
                >
                  <rect x="0" y="3" width="100" height="2" rx="1" className="fill-current opacity-20" />
                  <rect x="0" y="3" width={previewProgressPct} height="2" rx="1" className="fill-current opacity-100" />
                  <rect
                    x={Math.min(98, Math.max(0, previewProgressPct))}
                    y="0.5"
                    width="1.8"
                    height="7"
                    rx="0.9"
                    className="fill-current opacity-100"
                  />
                </svg>
                <input
                  type="range"
                  min={0}
                  max={effectivePreviewDuration > 0 ? effectivePreviewDuration : 1}
                  step={0.1}
                  value={effectivePreviewDuration > 0 ? Math.min(previewTime, effectivePreviewDuration) : 0}
                  onChange={handlePreviewSeek}
                  aria-label="Position dans l'aperçu vocal"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono-tabular leading-none text-[#525252] dark:text-[#A3A3A3]">
                <span>
                  {formatAudioTime(previewTime)} / {formatAudioTime(effectivePreviewDuration)}
                </span>
                <span className="font-sans">Aperçu</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onSendVoicePreview}
            disabled={uploadingVoice}
            aria-label={uploadingVoice ? 'Envoi du message vocal en cours' : 'Envoyer le message vocal'}
            title="Envoyer le vocal"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] hover:opacity-90 flex items-center justify-center shrink-0 disabled:opacity-50 transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${focusRingClass}`}
          >
            {uploadingVoice ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      ) : (
        /* MODE 3: MODERN COMPACT HORIZONTAL COMPOSER */
        <form onSubmit={onSubmit} className="w-full min-w-0 flex items-end gap-1">
          {/* Left actions: + Attachments & Discrete Emoji */}
          <div className="flex items-center shrink-0">
            <button
              ref={attachBtnRef}
              type="button"
              disabled={disabled || isBusy}
              onClick={() => {
                setEmojiMenuOpen(false);
                setAttachMenuOpen((prev) => !prev);
              }}
              aria-label="Ouvrir le menu des pièces jointes"
              aria-expanded={attachMenuOpen}
              aria-haspopup="menu"
              title="Pièces jointes"
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] disabled:opacity-45 transition-colors ${focusRingClass}`}
            >
              {uploadingMedia ? (
                <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Plus
                  className={`w-5 h-5 transition-transform duration-150 motion-reduce:transition-none ${
                    attachMenuOpen ? 'rotate-45' : ''
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              ref={emojiBtnRef}
              type="button"
              disabled={disabled || isBusy}
              onClick={() => {
                setAttachMenuOpen(false);
                setEmojiMenuOpen((prev) => !prev);
              }}
              aria-label="Insérer un emoji"
              aria-expanded={emojiMenuOpen}
              aria-haspopup="dialog"
              title="Emojis"
              className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-[#525252] dark:text-[#A3A3A3] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] disabled:opacity-45 transition-colors ${focusRingClass}`}
            >
              <Smile className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Center auto-expanding text field */}
          <div className="flex-1 min-w-0 min-h-[44px] flex items-center rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] focus-within:border-[#080808] dark:focus-within:border-white transition-colors">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              disabled={disabled}
              enterKeyHint="send"
              aria-label={placeholder}
              placeholder={placeholder}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              className={`w-full min-w-0 bg-transparent px-3 py-2.5 text-sm leading-[22px] text-[#080808] dark:text-white placeholder:text-[#737373] dark:placeholder:text-[#8A8A8A] resize-none outline-none max-h-[120px] ${
                isOverflowing ? 'overflow-y-auto' : 'overflow-hidden'
              }`}
            />
          </div>

          {/* Right action: Mic when empty, Send when typing */}
          <div className="shrink-0 flex items-center">
            {hasText ? (
              <button
                type="submit"
                disabled={disabled || isBusy}
                aria-label={sendLabel}
                title={sendLabel}
                className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] hover:opacity-90 flex items-center justify-center disabled:opacity-45 transition-transform duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 ${focusRingClass}`}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartRecording}
                disabled={disabled || isBusy}
                aria-label="Enregistrer un message vocal"
                title="Message vocal"
                className={`min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414] text-[#080808] dark:text-white hover:bg-[#EAEAEA] dark:hover:bg-[#1F1F1F] flex items-center justify-center disabled:opacity-45 transition-colors ${focusRingClass}`}
              >
                <Mic className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
