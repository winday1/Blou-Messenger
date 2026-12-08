import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  FileText,
  Forward,
  Globe,
  Info,
  MessageSquare,
  Mic,
  Paperclip,
  Phone,
  Pin,
  QrCode,
  Reply,
  Search,
  Send,
  Sparkles,
  Square,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { formatLocalTime, getCountryByIso } from '../data/countries';
import { apiFetch, uploadMediaFile } from '../services/api';
import { compressImageFile, formatBytes } from '../services/media';
import type { Message, PublicUserSearchItem } from '../types/blou';
import { Avatar } from './Avatar';
import { IntegratedUserProfile } from './IntegratedUserProfile';
import { OptionPickerPage } from './OptionPickerPage';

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

  const [rightPanel, setRightPanel] = useState<'none' | 'info' | 'search' | 'ai'>('none');
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatResults, setInChatResults] = useState<Message[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [downloadedAttachmentIds, setDownloadedAttachmentIds] = useState<Record<string, boolean>>({});

  // Recording voice note
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Camera capture
  const [showCamera, setShowCamera] = useState(false);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // BLOU AI state
  const [aiConsent, setAiConsent] = useState(false);
  const [aiTargetLang, setAiTargetLang] = useState('anglais');
  const [showAiLangPicker, setShowAiLangPicker] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiOutput, setAiOutput] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [transcriptsByMsg, setTranscriptsByMsg] = useState<Record<string, string>>({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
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

  useEffect(() => {
    if (!activeConversationId) return;
    loadMessages(activeConversationId).then(setHasMoreOlder).catch(() => {});
    markConversationRead(activeConversationId).catch(() => {});
    setSelectedIds([]);
    setMultiSelectMode(false);
    setReplyTo(null);
    setEditingMsg(null);
  }, [activeConversationId, loadMessages, markConversationRead]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, activeConversationId]);

  const filteredConversations = conversations;

  const handleTyping = (val: string) => {
    setDraft(val);
    if (!activeConversationId) return;
    sendWsEvent('typing:start', { conversationId: activeConversationId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      sendWsEvent('typing:stop', { conversationId: activeConversationId });
    }, 1500);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || !draft.trim()) return;

    if (editingMsg) {
      await apiFetch(`/api/messages/${editingMsg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ content: draft.trim() }),
      });
      setEditingMsg(null);
      setDraft('');
      return;
    }

    const text = draft.trim();
    setDraft('');
    sendWsEvent('typing:stop', { conversationId: activeConversationId });
    await sendMessage(activeConversationId, {
      type: 'text',
      content: text,
      replyToId: replyTo?.id || null,
    });
    setReplyTo(null);
  };

  const handleFileAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeConversationId) return;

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
  };

  const startVoiceRecording = async () => {
    if (!activeConversationId) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      audioChunksRef.current = [];
      setRecordSec(0);
      setRecording(true);

      recordTimerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 0 && activeConversationId) {
          const file = new File([blob], `vocal-${Date.now()}.webm`, { type: blob.type });
          const uploaded = await uploadMediaFile(file);
          await sendMessage(activeConversationId, {
            type: 'audio',
            content: '',
            attachments: [{ ...uploaded, durationSec: recordSec }],
          });
        }
        setRecording(false);
        setRecordSec(0);
      };
      mr.start();
    } catch {
      setRecording(false);
    }
  };

  const stopVoiceRecording = () => {
    mediaRecorderRef.current?.stop();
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

  const runAiTask = async (
    action: 'translate' | 'proofread' | 'suggest_replies' | 'summarize' | 'explain' | 'search_info',
    customContent?: string
  ) => {
    if (!aiConsent) {
      setAiError('Veuillez cocher votre consentement explicite avant d’envoyer du contenu à BLOU AI.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    setAiOutput(null);
    setAiSuggestions([]);
    try {
      const convContext = activeMessages
        .slice(-30)
        .filter((m) => m.content)
        .map((m) => `${m.senderName || 'Membre'}: ${m.content}`)
        .join('\n');

      const contentToSend = customContent || (action === 'proofread' ? draft : convContext);
      const res = await apiFetch<{ result?: string; suggestions?: string[] }>('/api/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          action,
          content: contentToSend,
          targetLanguage: aiTargetLang,
          question: aiQuestion,
          consentGranted: true,
        }),
      });
      if (res.suggestions) setAiSuggestions(res.suggestions);
      if (res.result) setAiOutput(res.result);
    } catch (err: any) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleTranscribeVoice = async (msg: Message) => {
    const att = msg.attachments[0];
    if (!att) return;
    setRightPanel('ai');
    if (!aiConsent) {
      setAiError('Cochez le consentement BLOU AI puis cliquez à nouveau sur Transcrire.');
      return;
    }
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch<{ transcript: string }>('/api/ai/transcribe', {
        method: 'POST',
        body: JSON.stringify({ fileUrl: att.url, mimeType: att.mimeType, consentGranted: true }),
      });
      setTranscriptsByMsg((prev) => ({ ...prev, [msg.id]: res.transcript }));
    } catch (err: any) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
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
  const typingUsers = activeConversationId ? typingUsersByConv[activeConversationId] || [] : [];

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

  if (showAiLangPicker) {
    return (
      <OptionPickerPage
        title="Langue de traduction"
        subtitle="BLOU AI · Traduction de conversation"
        selectedValue={aiTargetLang}
        options={[
          { value: 'français', label: 'Français', description: 'Traduire les messages vers le français', meta: 'FR', icon: Globe },
          { value: 'anglais', label: 'Anglais', description: 'Traduire les messages vers l’anglais', meta: 'EN', icon: Globe },
          { value: 'espagnol', label: 'Espagnol', description: 'Traduire les messages vers l’espagnol', meta: 'ES', icon: Globe },
          { value: 'portugais', label: 'Portugais', description: 'Traduire les messages vers le portugais', meta: 'PT', icon: Globe },
          { value: 'swahili', label: 'Swahili', description: 'Traduire les messages vers le kiswahili', meta: 'SW', icon: Globe },
        ]}
        onSelect={(nextLang) => {
          setAiTargetLang(nextLang);
          setShowAiLangPicker(false);
        }}
        onBack={() => setShowAiLangPicker(false)}
      />
    );
  }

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
        } flex-1 min-w-0 flex-col bg-white dark:bg-[#080808]`}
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
            <div className="shrink-0 h-14 px-3 md:px-4 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConversationId(null)}
                  className="md:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => activePeer && setSelectedBlouIdUsername(activePeer.username)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar
                    src={activeConv.avatarUrl || activePeer?.avatarUrl}
                    name={activeConv.title || (activePeer ? `${activePeer.firstName} ${activePeer.lastName}` : 'Chat')}
                    size="sm"
                    isOnline={activePeer?.isOnline}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      {activeConv.title || (activePeer ? `${activePeer.firstName} ${activePeer.lastName}` : 'Discussion')}
                    </p>
                    <p className="text-[11px] text-[#8A8A8A] truncate">
                      {typingUsers.length > 0
                        ? t.chats.typing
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
                  onClick={() => setRightPanel(rightPanel === 'ai' ? 'none' : 'ai')}
                  title={t.chats.blouAi}
                  className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg ${
                    rightPanel === 'ai' ? 'bg-[#080808] text-white dark:bg-white dark:text-[#080808]' : 'hover:bg-[#F5F5F5] dark:hover:bg-[#141414]'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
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
            <div className="flex-1 overflow-y-auto px-3 md:px-5 py-4 space-y-3">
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

              {activeMessages.length === 0 ? (
                <p className="text-center text-xs text-[#8A8A8A] py-12">{t.chats.noMessages}</p>
              ) : (
                activeMessages.map((msg) => {
                  const isMine = msg.senderId === user?.id;
                  const isSelected = selectedIds.includes(msg.id);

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

                      <div
                        className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1.5 ${
                          isMine
                            ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] rounded-br-sm'
                            : 'bg-[#F5F5F5] dark:bg-[#161616] text-[#080808] dark:text-white border border-[#EAEAEA] dark:border-[#242424] rounded-bl-sm'
                        }`}
                      >
                        {msg.forwardedFromId && (
                          <p className="text-[10px] opacity-70 italic">Transféré</p>
                        )}

                        {msg.replyPreview && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-black/10 dark:bg-white/10 text-xs">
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
                                  <div key={att.id} className="space-y-1.5">
                                    <audio src={att.url} controls className="max-w-[240px] h-9" />
                                    <button
                                      type="button"
                                      onClick={() => handleTranscribeVoice(msg)}
                                      className="text-[11px] underline opacity-80 block"
                                    >
                                      Transcrire avec BLOU AI
                                    </button>
                                    {transcriptsByMsg[msg.id] && (
                                      <p className="text-xs opacity-90 pt-1 border-t border-current/15">
                                        {transcriptsByMsg[msg.id]}
                                      </p>
                                    )}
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

            {/* Fixed Bottom Composer */}
            <form
              onSubmit={handleSend}
              className="shrink-0 p-2.5 md:p-3 border-t border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] flex items-center gap-1.5"
            >
              <label className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] cursor-pointer text-[#8A8A8A]">
                <Paperclip className="w-4 h-4" />
                <input
                  type="file"
                  accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt"
                  onChange={handleFileAttachment}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={openCamera}
                aria-label="Caméra"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] text-[#8A8A8A]"
              >
                <Camera className="w-4 h-4" />
              </button>

              {recording ? (
                <button
                  type="button"
                  onClick={stopVoiceRecording}
                  className="px-3 h-10 rounded-lg bg-red-600 text-white text-xs font-mono-tabular inline-flex items-center gap-1.5 shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{recordSec}s</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startVoiceRecording}
                  aria-label="Microphone"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] text-[#8A8A8A]"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}

              <input
                type="text"
                value={draft}
                onChange={(e) => handleTyping(e.target.value)}
                placeholder={t.chats.typeMessage}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
              />

              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label={t.chats.send}
                className="min-w-[42px] min-h-[42px] px-3 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] flex items-center justify-center disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* RIGHT OPTIONAL PANEL (Search / Info / BLOU AI) */}
      {activeConv && !inspectedUser && rightPanel !== 'none' && (
        <aside className="fixed inset-0 md:static z-40 md:w-80 lg:w-96 shrink-0 border-l border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0B0B0B] flex flex-col">
          <div className="shrink-0 h-14 px-4 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
            <span className="text-sm font-semibold">
              {rightPanel === 'search' && t.chats.searchInChat}
              {rightPanel === 'info' && 'Détails de la discussion'}
              {rightPanel === 'ai' && t.chats.blouAi}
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

            {rightPanel === 'ai' && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] space-y-2">
                  <p className="text-xs leading-relaxed">
                    BLOU AI est facultatif. Aucune conversation privée n’est transmise automatiquement sans votre consentement explicite.
                  </p>
                  <label className="flex items-start gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiConsent}
                      onChange={(e) => setAiConsent(e.target.checked)}
                      className="mt-0.5 accent-[#080808] dark:accent-white"
                    />
                    <span>J’autorise l’envoi ponctuel des messages sélectionnés à BLOU AI.</span>
                  </label>
                </div>

                <div className="space-y-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAiLangPicker(true)}
                      className="flex-1 min-h-[38px] px-2.5 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-1.5 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
                    >
                      <span className="truncate font-medium">
                        Traduire en{' '}
                        {aiTargetLang.charAt(0).toUpperCase() + aiTargetLang.slice(1)}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#8A8A8A] shrink-0" />
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => {
                        const last = [...activeMessages].reverse().find((m) => m.content);
                        if (last) runAiTask('translate', last.content);
                      }}
                      className="px-3 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold"
                    >
                      Traduire
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => runAiTask('summarize')}
                      className="px-3 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                    >
                      Résumer
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => runAiTask('suggest_replies')}
                      className="px-3 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                    >
                      Proposer réponses
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading || !draft.trim()}
                      onClick={() => runAiTask('proofread')}
                      className="px-3 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium hover:bg-[#F5F5F5] dark:hover:bg-[#141414] disabled:opacity-40"
                    >
                      Corriger brouillon
                    </button>
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => {
                        const last = [...activeMessages].reverse().find((m) => m.content);
                        if (last) runAiTask('explain', last.content);
                      }}
                      className="px-3 py-2 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                    >
                      Expliquer dernier
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (aiQuestion.trim()) runAiTask('search_info');
                    }}
                    className="flex gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      placeholder="Retrouver une info dans ce chat..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                    />
                    <button type="submit" className="px-3 py-2 rounded-lg bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-xs font-semibold">
                      OK
                    </button>
                  </form>
                </div>

                {aiLoading && <p className="text-xs text-[#8A8A8A]">{t.common.loading}</p>}
                {aiError && <p className="text-xs text-red-600">{aiError}</p>}
                {aiOutput && (
                  <div className="p-3 rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] text-xs whitespace-pre-wrap leading-relaxed">
                    {aiOutput}
                    <button
                      type="button"
                      onClick={() => setDraft(aiOutput)}
                      className="block mt-2 underline font-medium"
                    >
                      Utiliser dans le champ de message
                    </button>
                  </div>
                )}
                {aiSuggestions.length > 0 && (
                  <div className="space-y-1.5">
                    {aiSuggestions.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setDraft(s)}
                        className="w-full text-left p-2.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs hover:bg-[#F5F5F5] dark:hover:bg-[#141414]"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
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
