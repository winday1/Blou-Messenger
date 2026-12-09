import {
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  Forward,
  Info,
  MessageSquare,
  Phone,
  Pin,
  QrCode,
  Reply,
  Search,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { formatLocalTime, getCountryByIso } from '../data/countries';
import { apiFetch, uploadMediaFile } from '../services/api';
import { compressImageFile, formatBytes } from '../services/media';
import type { Message, PublicUserSearchItem } from '../types/blou';
import { Avatar } from './Avatar';
import { ChatComposer, type VoicePreviewData } from './ChatComposer';
import { IntegratedUserProfile } from './IntegratedUserProfile';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '👏', '🙏'];

export function ChatsSection() {
  const {
    user,
    settings,
    t,
    language,
    conversations,
    activeConversationId,
    setActiveConversationId,
    messagesByConv,
    pinnedByConv,
    typingUsersByConv,
    outbox,
    loadMessages,
    sendMessage,
    sendWsEvent,
    setSelectedBlouIdUsername,
    setIsInspectingChatProfile,
    setActiveCall,
    openDirectChat,
    incomingConnectionRequests,
    refreshConnectionRequests,
    markConversationRead,
  } = useBlou();

  const [convSearch, setConvSearch] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<PublicUserSearchItem[]>([]);
  const [userSearching, setUserSearching] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchTotal, setSearchTotal] = useState(0);
  const [loadingMoreUsers, setLoadingMoreUsers] = useState(false);
  const [inspectedUser, setInspectedUser] = useState<PublicUserSearchItem | null>(null);
  const [reqActionId, setReqActionId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);

  const [rightPanel, setRightPanel] = useState<'none' | 'info' | 'search'>('none');
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatResults, setInChatResults] = useState<Message[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [downloadedAttachmentIds, setDownloadedAttachmentIds] = useState<Record<string, boolean>>({});

  // Recording & preview voice note
  const [recording, setRecording] = useState(false);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [recordSec, setRecordSec] = useState(0);
  const [waveformLevels, setWaveformLevels] = useState<number[]>([30, 50, 70, 40, 60, 80, 50, 70, 40, 60, 50, 30]);
  const [voicePreview, setVoicePreview] = useState<VoicePreviewData | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const recordingConvIdRef = useRef<string | null>(null);
  const recordingCancelledRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Camera capture
  const [showCamera, setShowCamera] = useState(false);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);
  const lastTypingConvRef = useRef<string | null>(null);
  const lastAutoOpenedBlouIdRef = useRef<string>('');

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  );

  const activePeer = useMemo(() => {
    if (!activeConv || activeConv.type !== 'direct') return null;
    return activeConv.members.find((m) => m.userId !== user?.id)?.profile || null;
  }, [activeConv, user?.id]);

  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    const base = messagesByConv[activeConversationId] || [];
    const queued = outbox
      .filter((o) => o.conversationId === activeConversationId)
      .filter((o) => !base.some((m) => m.clientMessageId === o.clientMessageId))
      .map(
        (o): Message => ({
          id: `outbox-${o.clientMessageId}`,
          clientMessageId: o.clientMessageId,
          conversationId: o.conversationId,
          senderId: user?.id || '',
          senderName: user ? `${user.firstName} ${user.lastName}` : '',
          type: o.type,
          content: o.content,
          isEdited: false,
          isDeletedForAll: false,
          isPinned: false,
          status: 'pending',
          attachments: (o.attachments || []).map((a, idx) => ({ id: `oa-${idx}`, messageId: '', ...a })),
          reactions: [],
          receipts: [],
          createdAt: o.createdAt,
          updatedAt: o.createdAt,
        })
      );
    return [...base, ...queued];
  }, [activeConversationId, messagesByConv, outbox, user]);

  const stopTypingNow = useCallback(
    (convId?: string | null) => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      const targetConv = convId ?? lastTypingConvRef.current;
      if (isTypingSentRef.current && targetConv) {
        sendWsEvent('typing:stop', { conversationId: targetConv });
      }
      isTypingSentRef.current = false;
      lastTypingSentAtRef.current = 0;
    },
    [sendWsEvent]
  );

  const clearVoicePreview = useCallback(() => {
    setVoicePreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!activeConversationId) return;
    loadMessages(activeConversationId).then(setHasMoreOlder).catch(() => {});
    markConversationRead(activeConversationId).catch(() => {});
    setSelectedIds([]);
    setMultiSelectMode(false);
    setReplyTo(null);
    setEditingMsg(null);
    clearVoicePreview();
    setVoiceError(null);
    return () => {
      stopTypingNow(activeConversationId);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        recordingCancelledRef.current = true;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      clearVoicePreview();
    };
  }, [activeConversationId, loadMessages, markConversationRead, stopTypingNow, clearVoicePreview]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopTypingNow();
      }
    };
    const handlePageLeave = () => {
      stopTypingNow();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageLeave);
    window.addEventListener('beforeunload', handlePageLeave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageLeave);
      window.removeEventListener('beforeunload', handlePageLeave);
      stopTypingNow();
    };
  }, [stopTypingNow]);

  const activeTypingCount = activeConversationId ? (typingUsersByConv[activeConversationId] || []).length : 0;

  useEffect(() => {
    setIsInspectingChatProfile(Boolean(inspectedUser));
    return () => {
      setIsInspectingChatProfile(false);
    };
  }, [inspectedUser, setIsInspectingChatProfile]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, activeTypingCount, activeConversationId]);

  useEffect(() => {
    if (!activeConversationId) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const onViewportResize = () => {
      messagesEndRef.current?.scrollIntoView({ block: 'end' });
    };
    vv.addEventListener('resize', onViewportResize);
    return () => {
      vv.removeEventListener('resize', onViewportResize);
    };
  }, [activeConversationId]);

  const filteredConversations = conversations;

  const handleTyping = (val: string) => {
    setDraft(val);
    if (!activeConversationId || editingMsg) {
      if (isTypingSentRef.current) stopTypingNow(activeConversationId);
      return;
    }
    if (!val.trim()) {
      stopTypingNow(activeConversationId);
      return;
    }
    const now = Date.now();
    if (!isTypingSentRef.current || now - lastTypingSentAtRef.current >= 2000) {
      sendWsEvent('typing:start', { conversationId: activeConversationId });
      isTypingSentRef.current = true;
      lastTypingSentAtRef.current = now;
      lastTypingConvRef.current = activeConversationId;
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      stopTypingNow(activeConversationId);
    }, 2600);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || !draft.trim()) return;

    setVoiceError(null);
    if (editingMsg) {
      try {
        await apiFetch(`/api/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ content: draft.trim() }),
        });
        setEditingMsg(null);
        setDraft('');
      } catch (err: any) {
        setVoiceError(err?.message || 'Impossible de modifier le message.');
      }
      return;
    }

    const text = draft.trim();
    const replyTarget = replyTo?.id || null;
    setDraft('');
    stopTypingNow(activeConversationId);
    try {
      await sendMessage(activeConversationId, {
        type: 'text',
        content: text,
        replyToId: replyTarget,
      });
      setReplyTo(null);
    } catch (err: any) {
      setDraft((cur) => (cur ? cur : text));
      setVoiceError(err?.message || "Impossible d'envoyer le message.");
    }
  };

  const handleSelectedFile = async (file: File) => {
    if (!file || !activeConversationId || uploadingMedia) return;
    setVoiceError(null);
    setUploadingMedia(true);
    try {
      let uploadFileObj = file;
      let msgType: Message['type'] = 'document';
      if (file.type.startsWith('image/')) {
        msgType = 'image';
        if (settings?.blouConnectEnabled) {
          uploadFileObj = await compressImageFile(file, settings.imageCompressionQuality);
        }
      } else if (file.type.startsWith('video/')) {
        msgType = 'video';
      } else if (file.type.startsWith('audio/')) {
        msgType = 'audio';
      }

      const uploaded = await uploadMediaFile(uploadFileObj);
      await sendMessage(activeConversationId, {
        type: msgType,
        content: msgType === 'document' ? uploaded.fileName : '',
        replyToId: replyTo?.id || null,
        attachments: [uploaded],
      });
      setReplyTo(null);
    } catch (err: any) {
      setVoiceError(err?.message || "Impossible d'envoyer le fichier.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const pickSupportedAudioFormat = (): { mimeType: string; ext: string; cleanMime: string } => {
    const candidates: Array<{ mimeType: string; ext: string; cleanMime: string }> = [
      { mimeType: 'audio/webm;codecs=opus', ext: 'webm', cleanMime: 'audio/webm' },
      { mimeType: 'audio/webm', ext: 'webm', cleanMime: 'audio/webm' },
      { mimeType: 'audio/mp4', ext: 'm4a', cleanMime: 'audio/mp4' },
      { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg', cleanMime: 'audio/ogg' },
      { mimeType: 'audio/ogg', ext: 'ogg', cleanMime: 'audio/ogg' },
    ];
    if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
      for (const item of candidates) {
        if (MediaRecorder.isTypeSupported(item.mimeType)) {
          return item;
        }
      }
    }
    return { mimeType: '', ext: 'webm', cleanMime: 'audio/webm' };
  };

  const measureAudioBlobDuration = async (blob: Blob, fallbackSeconds: number): Promise<number> => {
    // 1. Try decoding exact audio buffer duration via Web Audio API
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        try {
          const arrayBuffer = await blob.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuffer);
          if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
            return Math.max(1, Math.round(decoded.duration));
          }
        } finally {
          ctx.close().catch(() => {});
        }
      }
    } catch {
      // Fallback below
    }

    // 2. Fallback to temporary <audio> element metadata
    try {
      const url = URL.createObjectURL(blob);
      const probed = await new Promise<number>((resolve) => {
        const audio = new Audio();
        let settled = false;
        const finish = (val: number) => {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(url);
          resolve(val);
        };
        const timer = window.setTimeout(() => finish(0), 1500);
        audio.onloadedmetadata = () => {
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            clearTimeout(timer);
            finish(audio.duration);
          }
        };
        audio.onerror = () => {
          clearTimeout(timer);
          finish(0);
        };
        audio.src = url;
      });
      if (probed > 0) {
        return Math.max(1, Math.round(probed));
      }
    } catch {
      // Fallback below
    }

    return Math.max(1, Math.round(fallbackSeconds));
  };

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        recordingCancelledRef.current = true;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
      clearVoicePreview();
    };
  }, [clearVoicePreview]);

  const startVoiceRecording = async () => {
    if (!activeConversationId || recording || uploadingVoice) return;
    setVoiceError(null);
    clearVoicePreview();
    recordingCancelledRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          analyserRef.current = analyser;
          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const updateWaveform = () => {
            if (!analyserRef.current) return;
            analyserRef.current.getByteFrequencyData(dataArray);
            const levels: number[] = [];
            const step = Math.floor(dataArray.length / 12) || 1;
            for (let i = 0; i < 12; i++) {
              let sum = 0;
              for (let j = 0; j < step; j++) {
                sum += dataArray[i * step + j] || 0;
              }
              const avg = sum / step;
              const pct = Math.max(15, Math.min(95, Math.round((avg / 255) * 100)));
              levels.push(pct);
            }
            setWaveformLevels(levels);
            animFrameRef.current = requestAnimationFrame(updateWaveform);
          };
          updateWaveform();
        } catch {
          // ignore
        }
      }

      const picked = pickSupportedAudioFormat();
      const mr = picked.mimeType
        ? new MediaRecorder(stream, { mimeType: picked.mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = mr;
      audioChunksRef.current = [];
      recordingConvIdRef.current = activeConversationId;
      recordStartedAtRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordSec(elapsed);
      }, 250);

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      mr.onerror = () => {
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          audioCtxRef.current.close().catch(() => {});
        }
        audioCtxRef.current = null;
        analyserRef.current = null;
        stream.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        audioChunksRef.current = [];
        recordingCancelledRef.current = false;
        setRecording(false);
        setRecordSec(0);
        setVoiceError("L'enregistrement vocal a été interrompu.");
      };

      mr.onstop = async () => {
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          audioCtxRef.current.close().catch(() => {});
        }
        audioCtxRef.current = null;
        analyserRef.current = null;

        const wasCancelled = recordingCancelledRef.current;
        recordingCancelledRef.current = false;
        const targetConvId = recordingConvIdRef.current;
        const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartedAtRef.current) / 1000));
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];

        // Release mic tracks cleanly only after MediaRecorder has flushed all chunks
        stream.getTracks().forEach((tr) => tr.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setRecording(false);
        setRecordSec(0);

        if (wasCancelled || !targetConvId) {
          return;
        }

        const actualMime = (mr.mimeType || picked.cleanMime || 'audio/webm').split(';')[0].trim();
        const ext = actualMime.includes('mp4')
          ? 'm4a'
          : actualMime.includes('ogg')
            ? 'ogg'
            : picked.ext;
        const blob = new Blob(chunks, { type: actualMime || 'audio/webm' });

        if (blob.size > 0) {
          const exactDuration = await measureAudioBlobDuration(blob, elapsedSec);
          const objectUrl = URL.createObjectURL(blob);
          setVoicePreview({
            blob,
            mimeType: actualMime || 'audio/webm',
            ext,
            durationSec: exactDuration,
            objectUrl,
          });
        }
      };

      // Use 250ms timeslices so chunks are collected continuously without drops on long recordings
      mr.start(250);
    } catch {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
      analyserRef.current = null;
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
      setRecording(false);
      setVoiceError("Impossible d'accéder au microphone.");
    }
  };

  const stopVoiceRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr || mr.state === 'inactive') return;
    recordingCancelledRef.current = false;
    try {
      if (mr.state === 'recording' && typeof mr.requestData === 'function') {
        mr.requestData();
      }
    } catch {
      // ignore if requestData is unsupported in current browser state
    }
    mr.stop();
  };

  const cancelVoiceRecording = () => {
    try {
      navigator.vibrate?.([40, 30, 40]);
    } catch {
      // ignore
    }
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    animFrameRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    analyserRef.current = null;
    recordingCancelledRef.current = true;
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {
        // fallback cleanup below
      }
    } else {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      setRecording(false);
      setRecordSec(0);
    }
  };

  const sendVoicePreview = async () => {
    if (!voicePreview || !activeConversationId || uploadingVoice) return;
    const targetConvId = activeConversationId;
    const preview = voicePreview;
    setVoiceError(null);
    setUploadingVoice(true);
    try {
      const file = new File([preview.blob], `vocal-${Date.now()}.${preview.ext}`, {
        type: preview.mimeType || 'audio/webm',
      });
      const uploaded = await uploadMediaFile(file);
      await sendMessage(targetConvId, {
        type: 'audio',
        content: '',
        replyToId: replyTo?.id || null,
        attachments: [
          {
            ...uploaded,
            mimeType: uploaded.mimeType || preview.mimeType || 'audio/webm',
            durationSec: preview.durationSec,
          },
        ],
      });
      clearVoicePreview();
      setReplyTo(null);
    } catch (err: any) {
      setVoiceError(err?.message || "Impossible d'envoyer le message vocal.");
    } finally {
      setUploadingVoice(false);
    }
  };

  const openCamera = async () => {
    setShowCamera(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      cameraStreamRef.current = stream;
      if (videoPreviewRef.current) videoPreviewRef.current.srcObject = stream;
    } catch {
      setShowCamera(false);
    }
  };

  const closeCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    cameraStreamRef.current = null;
    setShowCamera(false);
  };

  const capturePhoto = async () => {
    if (!videoPreviewRef.current || !activeConversationId) return;
    const video = videoPreviewRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      let file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      if (settings?.blouConnectEnabled) {
        file = await compressImageFile(file, settings.imageCompressionQuality);
      }
      const uploaded = await uploadMediaFile(file);
      await sendMessage(activeConversationId, {
        type: 'image',
        content: '',
        attachments: [uploaded],
      });
      closeCamera();
    }, 'image/jpeg');
  };

  const handleStartCall = async (callType: 'audio' | 'video') => {
    if (!activeConv) return;
    const title = activeConv.title || (activePeer ? `${activePeer.firstName} ${activePeer.lastName}` : 'Appel BLOU');
    const res = await apiFetch<{ callId: string; isGroup: boolean }>('/api/calls', {
      method: 'POST',
      body: JSON.stringify({ conversationId: activeConv.id, callType }),
    });
    setActiveCall({
      callId: res.callId,
      conversationId: activeConv.id,
      callType,
      isGroup: res.isGroup,
      isInitiator: true,
      peerName: title,
      peerAvatar: activeConv.avatarUrl || activePeer?.avatarUrl,
    });
  };

  const handleBulkDelete = async () => {
    for (const id of selectedIds) {
      await apiFetch(`/api/messages/${id}?scope=me`, { method: 'DELETE' }).catch(() => {});
    }
    if (activeConversationId) await loadMessages(activeConversationId);
    setSelectedIds([]);
    setMultiSelectMode(false);
  };

  const handleBulkCopy = () => {
    const text = activeMessages
      .filter((m) => selectedIds.includes(m.id) && m.content)
      .map((m) => `${m.senderName}: ${m.content}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setSelectedIds([]);
    setMultiSelectMode(false);
  };

  const activePinned = activeConversationId ? pinnedByConv[activeConversationId] || [] : [];
  const typingUsers = useMemo(() => {
    if (!activeConversationId) return [];
    return (typingUsersByConv[activeConversationId] || []).filter((id) => id !== user?.id);
  }, [activeConversationId, typingUsersByConv, user?.id]);

  const typingAuthorNames = useMemo(() => {
    if (!activeConv || typingUsers.length === 0) return [];
    return typingUsers
      .map((typerId) => activeConv.members.find((m) => m.userId === typerId)?.profile.firstName || '')
      .filter(Boolean);
  }, [activeConv, typingUsers]);

  const headerTypingLabel = useMemo(() => {
    if (typingUsers.length === 0) return '';
    if (activeConv?.type === 'direct' || typingAuthorNames.length === 0) {
      return t.chats.typing;
    }
    if (typingAuthorNames.length === 1) {
      return `${typingAuthorNames[0]} ${t.chats.typing}`;
    }
    return `${typingAuthorNames.slice(0, 2).join(', ')} · ${t.chats.typing}`;
  }, [activeConv?.type, typingAuthorNames, typingUsers.length, t.chats.typing]);

  useEffect(() => {
    const trimmed = convSearch.trim();
    if (!trimmed) {
      setUserSearchResults([]);
      setUserSearching(false);
      setSearchPage(1);
      setSearchHasMore(false);
      setSearchTotal(0);
      lastAutoOpenedBlouIdRef.current = '';
      return;
    }
    let cancelled = false;
    setUserSearching(true);
    setSearchPage(1);
    const timer = window.setTimeout(async () => {
      try {
        const data = await apiFetch<{
          users: PublicUserSearchItem[];
          page: number;
          total: number;
          hasMore: boolean;
        }>(`/api/users/search?q=${encodeURIComponent(trimmed)}&page=1&limit=15`);
        if (!cancelled) {
          const filtered = data.users.filter((u) => u.id !== user?.id);
          setUserSearchResults(filtered);
          setSearchPage(data.page || 1);
          setSearchTotal(data.total || data.users.length);
          setSearchHasMore(Boolean(data.hasMore));

          const normalized = trimmed.toUpperCase();
          if (/^BLU-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
            const exact = filtered.find((u) => u.blouId?.toUpperCase() === normalized);
            if (exact && lastAutoOpenedBlouIdRef.current !== normalized) {
              lastAutoOpenedBlouIdRef.current = normalized;
              setInspectedUser(exact);
            }
          } else {
            lastAutoOpenedBlouIdRef.current = '';
          }
        }
      } catch {
        if (!cancelled) {
          setUserSearchResults([]);
          setSearchHasMore(false);
          setSearchTotal(0);
        }
      } finally {
        if (!cancelled) setUserSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [convSearch, user?.id]);

  const handleLoadMoreUsers = async () => {
    const trimmed = convSearch.trim();
    if (!trimmed || loadingMoreUsers || !searchHasMore) return;
    setLoadingMoreUsers(true);
    try {
      const nextPage = searchPage + 1;
      const data = await apiFetch<{
        users: PublicUserSearchItem[];
        page: number;
        total: number;
        hasMore: boolean;
      }>(`/api/users/search?q=${encodeURIComponent(trimmed)}&page=${nextPage}&limit=15`);
      setUserSearchResults((prev) => {
        const existingIds = new Set(prev.map((x) => x.id));
        const additions = data.users.filter((u) => u.id !== user?.id && !existingIds.has(u.id));
        return [...prev, ...additions];
      });
      setSearchPage(data.page || nextPage);
      setSearchTotal(data.total || searchTotal);
      setSearchHasMore(Boolean(data.hasMore));
    } finally {
      setLoadingMoreUsers(false);
    }
  };

  const handleQuickRespondRequest = async (requestId: string, action: 'accept' | 'decline') => {
    if (reqActionId) return;
    setReqActionId(requestId);
    try {
      await apiFetch(`/api/connections/requests/${encodeURIComponent(requestId)}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await refreshConnectionRequests();
    } finally {
      setReqActionId(null);
    }
  };

  const isSearchActive = convSearch.trim().length > 0;

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* LEFT: Conversations List OR Integrated People Search Results */}
      <aside
        className={`${
          activeConversationId || inspectedUser ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-80 lg:w-96 shrink-0 border-r border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808]`}
      >
        <div className="shrink-0 p-3.5 border-b border-[#EAEAEA] dark:border-[#242424] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold">{t.chats.title}</h1>
              <span className="text-xs font-mono-tabular text-[#8A8A8A]">{conversations.length}</span>
            </div>
            {user && (
              <button
                type="button"
                onClick={() => setSelectedBlouIdUsername(user.username)}
                aria-label={t.profile.blouId}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{t.profile.blouId}</span>
              </button>
            )}
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Rechercher par nom, @utilisateur ou ID BLOU..."
              aria-label="Rechercher une personne sur BLOU"
              className="w-full pl-8 pr-8 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white transition-colors"
            />
            {isSearchActive && (
              <button
                type="button"
                onClick={() => {
                  setConvSearch('');
                  setInspectedUser(null);
                }}
                aria-label="Effacer la recherche"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EAEAEA] dark:divide-[#242424]">
          {isSearchActive ? (
            /* Integrated Search Results temporarily replacing usual conversations */
            <div>
              <div className="px-4 py-2 text-[11px] font-medium text-[#8A8A8A] bg-[#FAFAFA] dark:bg-[#0D0D0D] border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
                <span>Personnes BLOU</span>
                {!userSearching && (
                  <span className="font-mono-tabular">
                    {searchTotal} résultat{searchTotal > 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {userSearching ? (
                <p className="p-6 text-xs text-[#8A8A8A] text-center">Recherche en cours...</p>
              ) : userSearchResults.length === 0 ? (
                <p className="p-6 text-xs text-[#8A8A8A] text-center">Aucun résultat trouvé.</p>
              ) : (
                <div className="divide-y divide-[#EAEAEA] dark:divide-[#242424]">
                  {userSearchResults.map((u) => {
                    const c = getCountryByIso(u.countryCode);
                    const isInspected = inspectedUser?.id === u.id;
                    const connStatus = u.connection?.status || (u.isMutualContact ? 'accepted' : 'none');
                    const connDir = u.connection?.direction;
                    const statusLabel =
                      connStatus === 'accepted'
                        ? 'Connecté'
                        : connStatus === 'pending' && connDir === 'outgoing'
                          ? 'En attente'
                          : connStatus === 'pending' && connDir === 'incoming'
                            ? 'Invitation reçue'
                            : null;

                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => setInspectedUser(u)}
                        className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                          isInspected
                            ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                            : 'hover:bg-[#F5F5F5]/70 dark:hover:bg-[#141414]/70'
                        }`}
                      >
                        <Avatar
                          src={u.avatarUrl}
                          name={`${u.firstName} ${u.lastName}`}
                          size="md"
                          isOnline={u.isOnline}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold truncate text-[#080808] dark:text-white">
                              {u.firstName} {u.lastName}
                            </p>
                            {statusLabel && (
                              <span className="text-[11px] font-medium text-[#8A8A8A] shrink-0">
                                {statusLabel}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-mono-tabular text-[#8A8A8A] truncate mt-0.5">
                            @{u.username}
                            {u.blouId ? ` · ${u.blouId}` : ''} · {c.flag} {c.name}
                            {u.city ? ` · ${u.city}` : ''}
                          </p>
                          {u.bio && (
                            <p className="text-[11px] text-[#8A8A8A] truncate mt-0.5">
                              {u.bio}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {searchHasMore && (
                    <div className="p-3 text-center">
                      <button
                        type="button"
                        onClick={handleLoadMoreUsers}
                        disabled={loadingMoreUsers}
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium text-[#080808] dark:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414] disabled:opacity-50"
                      >
                        {loadingMoreUsers ? 'Chargement...' : 'Afficher plus de résultats'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Incoming Connection Requests when search is idle */}
              {incomingConnectionRequests.length > 0 && (
                <div className="bg-[#FAFAFA] dark:bg-[#0C0C0C]">
                  <div className="px-4 py-2 text-[11px] font-medium text-[#8A8A8A] flex items-center justify-between">
                    <span>Demandes de connexion</span>
                    <span className="font-mono-tabular">{incomingConnectionRequests.length}</span>
                  </div>
                  <div className="divide-y divide-[#EAEAEA] dark:divide-[#242424]">
                    {incomingConnectionRequests.map((reqItem) => {
                      const sender = reqItem.sender;
                      if (!sender) return null;
                      const busy = reqActionId === reqItem.id;
                      return (
                        <div key={reqItem.id} className="px-4 py-3 flex items-center justify-between gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              setInspectedUser({
                                ...sender,
                                connection: {
                                  id: reqItem.id,
                                  status: 'pending',
                                  direction: 'incoming',
                                  createdAt: reqItem.createdAt,
                                  respondedAt: null,
                                },
                              })
                            }
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                          >
                            <Avatar
                              src={sender.avatarUrl}
                              name={`${sender.firstName} ${sender.lastName}`}
                              size="sm"
                              isOnline={sender.isOnline}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate text-[#080808] dark:text-white">
                                {sender.firstName} {sender.lastName}
                              </p>
                              <p className="text-[11px] font-mono-tabular text-[#8A8A8A] truncate">
                                @{sender.username}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleQuickRespondRequest(reqItem.id, 'decline')}
                              aria-label="Refuser"
                              className="min-w-[34px] min-h-[34px] rounded-lg border border-[#EAEAEA] dark:border-[#2A2A2A] flex items-center justify-center hover:bg-[#F5F5F5] dark:hover:bg-[#1C1C1C] disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleQuickRespondRequest(reqItem.id, 'accept')}
                              aria-label="Accepter"
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Accepter</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredConversations.length === 0 ? (
                <p className="p-6 text-xs text-[#8A8A8A] text-center">{t.chats.emptyList}</p>
              ) : (
                filteredConversations.map((conv) => {
                  const peer = conv.type === 'direct' ? conv.members.find((m) => m.userId !== user?.id)?.profile : null;
                  const title = conv.title || (peer ? `${peer.firstName} ${peer.lastName}` : 'Discussion');
                  const isActive = conv.id === activeConversationId && !inspectedUser;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        setInspectedUser(null);
                        setActiveConversationId(conv.id);
                      }}
                      className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                        isActive
                          ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                          : 'hover:bg-[#F5F5F5]/60 dark:hover:bg-[#141414]/60'
                      }`}
                    >
                      <Avatar src={conv.avatarUrl || peer?.avatarUrl} name={title} size="md" isOnline={peer?.isOnline} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold truncate">{title}</p>
                          <span className="text-[11px] font-mono-tabular text-[#8A8A8A] shrink-0">
                            {formatLocalTime(conv.updatedAt, language)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          {(typingUsersByConv[conv.id]?.filter((id) => id !== user?.id).length || 0) > 0 ? (
                            <p className="text-xs font-medium text-[#080808] dark:text-white truncate">
                              {t.chats.typing}
                            </p>
                          ) : (
                            <p className="text-xs text-[#8A8A8A] truncate">
                              {conv.lastMessage?.isDeletedForAll
                                ? 'Message supprimé'
                                : conv.lastMessage?.content ||
                                  (conv.lastMessage?.type === 'audio'
                                    ? 'Message vocal'
                                    : conv.lastMessage?.attachments?.length
                                      ? 'Média'
                                      : 'Démarrer la discussion')}
                            </p>
                          )}
                          {conv.unreadCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[10px] font-mono-tabular font-semibold flex items-center justify-center shrink-0">
                              {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </>
          )}
        </div>
      </aside>

      {/* CENTER: Integrated Profile View OR Active Chat Thread */}
      <section
        className={`${
          activeConversationId || inspectedUser ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 min-h-0 flex-col bg-white dark:bg-[#080808]`}
      >
        {inspectedUser ? (
          <IntegratedUserProfile
            targetUser={inspectedUser}
            onBack={() => setInspectedUser(null)}
            onOpenChat={async (targetUserId) => {
              setInspectedUser(null);
              await openDirectChat(targetUserId);
            }}
            onProfileUpdated={(updated) => {
              setInspectedUser(updated);
              setUserSearchResults((prev) =>
                prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
              );
            }}
          />
        ) : !activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
            <h2 className="text-base font-semibold">{t.chats.selectConversation}</h2>
            <p className="text-xs text-[#8A8A8A] max-w-xs">{t.chats.selectHint}</p>
          </div>
        ) : (
          <>
            {/* Fixed Conversation Top Bar */}
            <div
              className={`shrink-0 ${
                activeConv.type === 'direct' ? 'pt-safe' : ''
              } px-2.5 sm:px-4 border-b border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] flex items-center justify-between gap-2`}
            >
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 h-14">
                <button
                  type="button"
                  onClick={() => {
                    setRightPanel('none');
                    setMultiSelectMode(false);
                    setSelectedIds([]);
                    setActiveConversationId(null);
                  }}
                  aria-label="Retour aux discussions"
                  className={`${
                    activeConv.type === 'direct' ? 'flex' : 'md:hidden flex'
                  } min-w-[44px] min-h-[44px] -ml-1 items-center justify-center rounded-full hover:bg-[#F5F5F5] dark:hover:bg-[#141414] shrink-0`}
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => activePeer && setSelectedBlouIdUsername(activePeer.username)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar
                    src={activePeer?.avatarUrl || activeConv.avatarUrl}
                    name={activeConv.title || (activePeer ? `${activePeer.firstName} ${activePeer.lastName}` : 'Chat')}
                    size="sm"
                    isOnline={activePeer?.isOnline}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {activeConv.title || (activePeer ? `${activePeer.firstName} ${activePeer.lastName}` : 'Discussion')}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        typingUsers.length > 0
                          ? 'font-medium text-[#080808] dark:text-white'
                          : 'text-[#8A8A8A]'
                      }`}
                    >
                      {typingUsers.length > 0
                        ? headerTypingLabel
                        : activePeer
                          ? activePeer.isOnline
                            ? t.chats.online
                            : activePeer.lastSeenAt
                              ? `Vu à ${formatLocalTime(activePeer.lastSeenAt, language)}`
                              : `@${activePeer.username}`
                          : `${activeConv.members.length} membres`}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleStartCall('audio')}
                  title={t.chats.callAudio}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                >
                  <Phone className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  title={t.chats.callVideo}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                >
                  <Video className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanel(rightPanel === 'search' ? 'none' : 'search')}
                  title={t.chats.searchInChat}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanel(rightPanel === 'info' ? 'none' : 'info')}
                  title="Informations"
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Pinned Message Banner */}
            {activePinned.length > 0 && (
              <div className="shrink-0 px-4 py-2 bg-[#F5F5F5] dark:bg-[#141414] border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-medium">
                    {activePinned[0].content || 'Message épinglé'}
                  </span>
                </div>
                <span className="text-[11px] text-[#8A8A8A] shrink-0 font-mono-tabular">
                  {activePinned.length} épinglé(s)
                </span>
              </div>
            )}

            {/* Multi-select Bulk Toolbar */}
            {multiSelectMode && (
              <div className="shrink-0 px-4 py-2 bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-between text-xs">
                <span>{selectedIds.length} sélectionné(s)</span>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={handleBulkCopy} className="inline-flex items-center gap-1">
                    <Copy className="w-3.5 h-3.5" /> Copier
                  </button>
                  <button type="button" onClick={handleBulkDelete} className="inline-flex items-center gap-1">
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMultiSelectMode(false);
                      setSelectedIds([]);
                    }}
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}

            {/* Scrollable Messages Area */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 md:px-5 py-4 space-y-3">
              {hasMoreOlder && activeMessages.length > 0 && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => loadMessages(activeConv.id, activeMessages[0].createdAt).then(setHasMoreOlder)}
                    className="px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs text-[#8A8A8A]"
                  >
                    Charger les messages précédents
                  </button>
                </div>
              )}

              {activeMessages.length === 0 && typingUsers.length === 0 ? (
                <p className="text-center text-xs text-[#8A8A8A] py-12">{t.chats.noMessages}</p>
              ) : (
                activeMessages.map((msg) => {
                  const isMine = msg.senderId === user?.id;
                  const isSelected = selectedIds.includes(msg.id);
                  const isVoiceBubble =
                    !msg.isDeletedForAll &&
                    (msg.type === 'audio' ||
                      msg.attachments.some((a) => a.mimeType.startsWith('audio/')));
                  const senderMember = activeConv.members.find((m) => m.userId === msg.senderId);
                  const voiceSenderName = isMine
                    ? `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim() || 'Vous'
                    : msg.senderName ||
                      `${senderMember?.profile.firstName ?? ''} ${senderMember?.profile.lastName ?? ''}`.trim() ||
                      'Contact';
                  const voiceSenderAvatar = isMine
                    ? user?.avatarUrl || msg.senderAvatar || null
                    : msg.senderAvatar || senderMember?.profile.avatarUrl || null;

                  const bubbleClassName = isVoiceBubble
                    ? `max-w-[88%] sm:max-w-[76%] rounded-xl px-2.5 py-2 text-sm space-y-1.5 ${
                        isMine
                          ? 'bg-[#080808] text-white border border-transparent dark:border-[#2C2C2C] rounded-br-sm'
                          : 'bg-[#F5F5F5] dark:bg-[#161616] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#262626] rounded-bl-sm'
                      }`
                    : `max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1.5 ${
                        isMine
                          ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] rounded-br-sm'
                          : 'bg-[#F5F5F5] dark:bg-[#161616] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#242424] rounded-bl-sm'
                      }`;

                  return (
                    <div
                      key={msg.id}
                      onClick={() => {
                        if (!multiSelectMode) return;
                        setSelectedIds((prev) =>
                          prev.includes(msg.id) ? prev.filter((x) => x !== msg.id) : [...prev, msg.id]
                        );
                      }}
                      className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
                        isSelected ? 'opacity-80 ring-1 ring-[#080808] dark:ring-white rounded-xl p-1' : ''
                      }`}
                    >
                      {!isMine && activeConv.type !== 'direct' && (
                        <span className="text-[11px] text-[#8A8A8A] mb-0.5 px-1">{msg.senderName}</span>
                      )}

                      <div className={bubbleClassName}>
                        {msg.forwardedFromId && (
                          <p className="text-[10px] opacity-70 italic">Transféré</p>
                        )}

                        {msg.replyPreview && (
                          <div
                            className={`px-2.5 py-1.5 rounded-lg text-xs ${
                              isVoiceBubble && isMine
                                ? 'bg-white/15'
                                : 'bg-black/10 dark:bg-white/10'
                            }`}
                          >
                            <p className="font-semibold text-[11px]">{msg.replyPreview.senderName}</p>
                            <p className="truncate opacity-80">{msg.replyPreview.content || msg.replyPreview.type}</p>
                          </div>
                        )}

                        {msg.isDeletedForAll ? (
                          <p className="italic opacity-60 text-xs">Ce message a été supprimé.</p>
                        ) : (
                          <>
                            {msg.attachments.map((att) => {
                              const needsManual =
                                settings?.manualMediaDownload && !isMine && !downloadedAttachmentIds[att.id];

                              if (needsManual) {
                                return (
                                  <button
                                    key={att.id}
                                    type="button"
                                    onClick={() =>
                                      setDownloadedAttachmentIds((prev) => ({ ...prev, [att.id]: true }))
                                    }
                                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-current/20 text-xs font-medium"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>
                                      Télécharger ({att.fileName} · {formatBytes(att.sizeBytes)})
                                    </span>
                                  </button>
                                );
                              }

                              if (att.mimeType.startsWith('image/')) {
                                return (
                                  <img
                                    key={att.id}
                                    src={att.url}
                                    alt={att.fileName}
                                    className="max-h-72 rounded-xl object-cover"
                                  />
                                );
                              }
                              if (att.mimeType.startsWith('video/')) {
                                return (
                                  <video key={att.id} src={att.url} controls className="max-h-72 rounded-xl" />
                                );
                              }
                              if (att.mimeType.startsWith('audio/')) {
                                return (
                                  <div key={att.url || att.id}>
                                    <VoiceMessagePlayer
                                      id={`${msg.id}-${att.id}`}
                                      src={att.url}
                                      durationSec={att.durationSec}
                                      isMine={isMine}
                                      senderName={voiceSenderName}
                                      senderAvatar={voiceSenderAvatar}
                                    />
                                  </div>
                                );
                              }
                              return (
                                <a
                                  key={att.id}
                                  href={att.url}
                                  download={att.fileName}
                                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-black/10 dark:bg-white/10 text-xs"
                                >
                                  <FileText className="w-4 h-4 shrink-0" />
                                  <span className="truncate">{att.fileName}</span>
                                  <span className="opacity-70 shrink-0">{formatBytes(att.sizeBytes)}</span>
                                </a>
                              );
                            })}

                            {msg.content && <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>}
                          </>
                        )}

                        <div className="flex items-center justify-end gap-1.5 text-[10px] opacity-70 font-mono-tabular">
                          {msg.isPinned && <Pin className="w-2.5 h-2.5" />}
                          {msg.isStarred && <Star className="w-2.5 h-2.5 fill-current" />}
                          {msg.isEdited && <span>modifié</span>}
                          <span>{formatLocalTime(msg.createdAt, language)}</span>
                          {isMine && (
                            <span>
                              {msg.status === 'pending' && <Clock className="w-3 h-3" />}
                              {msg.status === 'sent' && <Check className="w-3 h-3" />}
                              {msg.status === 'delivered' && <CheckCheck className="w-3 h-3" />}
                              {msg.status === 'read' && <CheckCheck className="w-3 h-3 text-sky-400" />}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Reactions row */}
                      {msg.reactions.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1 px-1">
                          {Object.entries(
                            msg.reactions.reduce<Record<string, number>>((acc, r) => {
                              acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                              return acc;
                            }, {})
                          ).map(([emoji, count]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() =>
                                apiFetch(`/api/messages/${msg.id}/reactions`, {
                                  method: 'POST',
                                  body: JSON.stringify({ emoji }),
                                })
                              }
                              className="px-1.5 py-0.5 rounded-md bg-[#F5F5F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#242424] text-xs"
                            >
                              {emoji} {count > 1 ? count : ''}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Hover Message Actions */}
                      {!msg.isDeletedForAll && !msg.id.startsWith('temp-') && !msg.id.startsWith('outbox-') && (
                        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1 mt-1 px-1">
                          {QUICK_REACTIONS.slice(0, 4).map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() =>
                                apiFetch(`/api/messages/${msg.id}/reactions`, {
                                  method: 'POST',
                                  body: JSON.stringify({ emoji: em }),
                                })
                              }
                              className="text-xs px-1 hover:scale-110 transition-transform"
                            >
                              {em}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            title="Répondre"
                            className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setForwardMsg(msg)}
                            title="Transférer"
                            className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                          >
                            <Forward className="w-3.5 h-3.5" />
                          </button>
                          {msg.content && (
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(msg.content)}
                              title="Copier"
                              className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => apiFetch(`/api/messages/${msg.id}/pin`, { method: 'POST' })}
                            title="Épingler"
                            className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/messages/${msg.id}/star`, { method: 'POST' });
                              loadMessages(activeConv.id);
                            }}
                            title="Favori"
                            className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                          {isMine && msg.type === 'text' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setDraft(msg.content);
                              }}
                              title="Modifier"
                              className="p-1 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/messages/${msg.id}?scope=${isMine ? 'all' : 'me'}`, {
                                method: 'DELETE',
                              });
                              loadMessages(activeConv.id);
                            }}
                            title="Supprimer"
                            className="p-1 text-[#8A8A8A] hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMultiSelectMode(true);
                              setSelectedIds([msg.id]);
                            }}
                            className="text-[11px] text-[#8A8A8A] px-1"
                          >
                            Sélectionner
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {typingUsers.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label={headerTypingLabel}
                  className="flex flex-col items-start"
                >
                  {activeConv.type !== 'direct' && typingAuthorNames.length > 0 && (
                    <span className="text-[11px] text-[#8A8A8A] mb-0.5 px-1">
                      {typingAuthorNames.join(', ')}
                    </span>
                  )}
                  <div className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-2xl rounded-bl-sm bg-[#F5F5F5] dark:bg-[#161616] border border-[#EAEAEA] dark:border-[#242424]">
                    <span className="sr-only">{headerTypingLabel}</span>
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[#080808] dark:bg-white blou-typing-dot blou-typing-dot-1"
                    />
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[#080808] dark:bg-white blou-typing-dot blou-typing-dot-2"
                    />
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[#080808] dark:bg-white blou-typing-dot blou-typing-dot-3"
                    />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Edit Preview Bar */}
            {(replyTo || editingMsg) && (
              <div className="shrink-0 px-4 py-2 bg-[#F5F5F5] dark:bg-[#141414] border-t border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between text-xs">
                <div className="min-w-0">
                  <span className="font-semibold">
                    {editingMsg ? t.chats.editingMessage : `${t.chats.replyingTo} ${replyTo?.senderName}`}
                  </span>
                  <p className="truncate text-[#8A8A8A]">
                    {(editingMsg || replyTo)?.content || 'Média'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setEditingMsg(null);
                    if (editingMsg) setDraft('');
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Voice / Media Error Banner */}
            {voiceError && (
              <div
                role="alert"
                className="shrink-0 px-4 py-1.5 border-t border-[#EAEAEA] dark:border-[#242424] bg-[#FAFAFA] dark:bg-[#111111] flex items-center justify-between text-xs"
              >
                <span className="text-red-600 dark:text-red-400 truncate">{voiceError}</span>
                <button
                  type="button"
                  onClick={() => setVoiceError(null)}
                  aria-label="Fermer"
                  className="p-1.5 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Fixed Bottom Modern Composer */}
            <ChatComposer
              draft={draft}
              placeholder={t.chats.typeMessage}
              sendLabel={t.chats.send}
              isDirectChat={activeConv.type === 'direct'}
              recording={recording}
              recordSec={recordSec}
              waveformLevels={waveformLevels}
              voicePreview={voicePreview}
              uploadingVoice={uploadingVoice}
              uploadingMedia={uploadingMedia}
              textareaRef={composerTextareaRef}
              onDraftChange={handleTyping}
              onInputFocus={() => {
                window.setTimeout(() => {
                  messagesEndRef.current?.scrollIntoView({ block: 'end' });
                }, 150);
              }}
              onInputBlur={() => {
                if (!activeConversationId || !isTypingSentRef.current) return;
                if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
                typingTimeoutRef.current = window.setTimeout(() => {
                  stopTypingNow(activeConversationId);
                }, 1200);
              }}
              onSubmit={handleSend}
              onSelectFile={handleSelectedFile}
              onOpenCamera={openCamera}
              onStartRecording={startVoiceRecording}
              onStopRecording={stopVoiceRecording}
              onCancelRecording={cancelVoiceRecording}
              onSendVoicePreview={sendVoicePreview}
              onCancelVoicePreview={clearVoicePreview}
            />
          </>
        )}
      </section>

      {/* RIGHT OPTIONAL PANEL (Search / Info) */}
      {activeConv && !inspectedUser && rightPanel !== 'none' && (
        <aside className="fixed inset-0 md:static z-40 md:w-80 lg:w-96 shrink-0 pt-safe pb-safe md:pt-0 md:pb-0 border-l border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0B0B0B] flex flex-col">
          <div className="shrink-0 h-14 px-4 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
            <span className="text-sm font-semibold">
              {rightPanel === 'search' && t.chats.searchInChat}
              {rightPanel === 'info' && 'Détails de la discussion'}
            </span>
            <button type="button" onClick={() => setRightPanel('none')} className="p-1.5 rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {rightPanel === 'search' && (
              <div className="space-y-3">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!inChatQuery.trim()) return;
                    const res = await apiFetch<{ messages: Message[] }>(
                      `/api/conversations/${activeConv.id}/search?q=${encodeURIComponent(inChatQuery)}`
                    );
                    setInChatResults(res.messages);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="search"
                    value={inChatQuery}
                    onChange={(e) => setInChatQuery(e.target.value)}
                    placeholder="Mot-clé..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                  />
                  <button type="submit" className="px-3 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold">
                    OK
                  </button>
                </form>

                <div className="space-y-2">
                  {inChatResults.map((m) => (
                    <div key={m.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] text-xs">
                      <p className="font-semibold">{m.senderName}</p>
                      <p className="mt-0.5">{m.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rightPanel === 'info' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-[#8A8A8A] uppercase mb-2">{t.chats.pinnedMessages}</h3>
                  {activePinned.length === 0 ? (
                    <p className="text-xs text-[#8A8A8A]">Aucun message épinglé.</p>
                  ) : (
                    activePinned.map((m) => (
                      <div key={m.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] text-xs mb-1.5">
                        {m.content}
                      </div>
                    ))
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-[#8A8A8A] uppercase mb-2">{t.chats.starredMessages}</h3>
                  {activeMessages.filter((m) => m.isStarred).length === 0 ? (
                    <p className="text-xs text-[#8A8A8A]">Aucun message favori.</p>
                  ) : (
                    activeMessages
                      .filter((m) => m.isStarred)
                      .map((m) => (
                        <div key={m.id} className="p-2.5 rounded-lg bg-[#F5F5F5] dark:bg-[#141414] text-xs mb-1.5">
                          {m.content}
                        </div>
                      ))
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111111] border border-[#EAEAEA] dark:border-[#242424] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
              <span className="text-sm font-semibold">{t.chats.forwardTo}</span>
              <button type="button" onClick={() => setForwardMsg(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#EAEAEA] dark:divide-[#242424]">
              {conversations.map((c) => {
                const peer = c.type === 'direct' ? c.members.find((m) => m.userId !== user?.id)?.profile : null;
                const label = c.title || (peer ? `${peer.firstName} ${peer.lastName}` : 'Discussion');
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={async () => {
                      await sendMessage(c.id, {
                        type: forwardMsg.type,
                        content: forwardMsg.content,
                        forwardedFromId: forwardMsg.id,
                        attachments: forwardMsg.attachments.map((a) => ({
                          fileName: a.fileName,
                          mimeType: a.mimeType,
                          sizeBytes: a.sizeBytes,
                          url: a.url,
                          durationSec: a.durationSec,
                        })),
                      });
                      setForwardMsg(null);
                      setActiveConversationId(c.id);
                    }}
                    className="w-full px-4 py-3 text-left text-sm hover:bg-[#F5F5F5] dark:hover:bg-[#181818]"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Camera Capture Modal */}
      {showCamera && (
        <div className="fixed inset-0 z-50 bg-black text-white flex flex-col items-center justify-center p-4 space-y-4">
          <video ref={videoPreviewRef} autoPlay playsInline className="max-h-[70dvh] rounded-2xl bg-black" />
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={closeCamera}
              className="px-4 py-2 rounded-lg bg-white/15 text-xs font-semibold"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              onClick={capturePhoto}
              className="px-5 py-2.5 rounded-lg bg-white text-[#080808] text-xs font-semibold"
            >
              Prendre la photo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
