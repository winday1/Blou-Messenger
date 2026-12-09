import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { TRANSLATIONS, type TranslationStrings } from '../i18n/translations';
import { apiFetch, ensureTokenLoaded, getMemoryAuthToken, getWsUrl, setMemoryAuthToken } from '../services/api';
import type {
  CallRecord,
  Circle,
  ConnectionRequestItem,
  Conversation,
  LanguageCode,
  Message,
  NavSection,
  NotificationItem,
  UserProfile,
  UserSettings,
} from '../types/blou';

export interface OutboxItem {
  clientMessageId: string;
  conversationId: string;
  type: Message['type'];
  content: string;
  replyToId?: string | null;
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
    storagePath?: string | null;
    durationSec?: number | null;
  }>;
  createdAt: string;
}

export interface IncomingCallPayload {
  callId: string;
  conversationId: string;
  callType: 'audio' | 'video';
  isGroup: boolean;
  caller: UserProfile;
}

interface BlouContextValue {
  user: UserProfile | null;
  settings: UserSettings | null;
  theme: 'light' | 'dark';
  language: LanguageCode;
  t: TranslationStrings;
  activeSection: NavSection;
  setActiveSection: (s: NavSection) => void;
  connectionState: 'online' | 'offline' | 'reconnecting';
  conversations: Conversation[];
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  messagesByConv: Record<string, Message[]>;
  pinnedByConv: Record<string, Message[]>;
  typingUsersByConv: Record<string, string[]>;
  outbox: OutboxItem[];
  circles: Circle[];
  notifications: NotificationItem[];
  calls: CallRecord[];
  incomingConnectionRequests: ConnectionRequestItem[];
  outgoingConnectionRequests: ConnectionRequestItem[];
  selectedBlouIdUsername: string | null;
  setSelectedBlouIdUsername: (u: string | null) => void;
  isInspectingChatProfile: boolean;
  setIsInspectingChatProfile: (v: boolean) => void;
  pendingLiveId: string | null;
  setPendingLiveId: (id: string | null) => void;
  incomingCall: IncomingCallPayload | null;
  setIncomingCall: (c: IncomingCallPayload | null) => void;
  activeCall: {
    callId: string;
    conversationId: string;
    callType: 'audio' | 'video';
    isGroup: boolean;
    isInitiator: boolean;
    peerName: string;
    peerAvatar?: string | null;
  } | null;
  setActiveCall: React.Dispatch<
    React.SetStateAction<{
      callId: string;
      conversationId: string;
      callType: 'audio' | 'video';
      isGroup: boolean;
      isInitiator: boolean;
      peerName: string;
      peerAvatar?: string | null;
    } | null>
  >;
  appLocked: boolean;
  setAppLocked: (v: boolean) => void;
  wsRef: React.MutableRefObject<WebSocket | null>;
  completeLogin: (token: string, user: UserProfile, settings: UserSettings) => void;
  logout: () => Promise<void>;
  updateTheme: (theme: 'light' | 'dark') => Promise<void>;
  updateLanguage: (lang: LanguageCode) => Promise<void>;
  refreshSettings: (patch: Partial<UserSettings> & { appLockPin?: string | null }) => Promise<void>;
  refreshProfile: (user: UserProfile) => void;
  refreshConversations: () => Promise<void>;
  loadMessages: (conversationId: string, before?: string) => Promise<boolean>;
  sendMessage: (
    conversationId: string,
    payload: {
      type?: Message['type'];
      content: string;
      replyToId?: string | null;
      forwardedFromId?: string | null;
      attachments?: OutboxItem['attachments'];
    }
  ) => Promise<void>;
  openDirectChat: (targetUserId: string) => Promise<Conversation>;
  refreshCircles: (q?: string) => Promise<void>;
  refreshNotifications: () => Promise<void>;
  refreshCalls: () => Promise<void>;
  refreshConnectionRequests: () => Promise<void>;
  sendWsEvent: (event: string, payload: unknown) => void;
  wsSignalListeners: React.MutableRefObject<Set<(event: string, payload: any) => void>>;
  authInitializing: boolean;
  markConversationRead: (conversationId: string) => Promise<void>;
}

const BlouContext = createContext<BlouContextValue | null>(null);

const PREF_THEME_KEY = 'blou_pref_theme';
const PREF_LANG_KEY = 'blou_pref_lang';

function getOutboxStorageKey(userId: string) {
  return `blou_outbox_${userId}`;
}

function readStoredOutbox(userId: string): OutboxItem[] {
  try {
    const raw = localStorage.getItem(getOutboxStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredOutbox(userId: string, items: OutboxItem[]) {
  try {
    const key = getOutboxStorageKey(userId);
    if (items.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(items));
    }
  } catch {
    // ignore storage quota failures
  }
}

function isTransientSendError(err: any): boolean {
  const status = typeof err?.status === 'number' ? err.status : undefined;
  if (status === undefined) return true; // network/offline error
  return status === 408 || status === 429 || status >= 500;
}

export function BlouProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(PREF_THEME_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [language, setLanguage] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem(PREF_LANG_KEY) as LanguageCode | null;
    return saved && TRANSLATIONS[saved] ? saved : 'fr';
  });

  const [activeSection, setActiveSection] = useState<NavSection>('chats');
  const [connectionState, setConnectionState] = useState<'online' | 'offline' | 'reconnecting'>(
    navigator.onLine ? 'online' : 'offline'
  );
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, Message[]>>({});
  const [pinnedByConv, setPinnedByConv] = useState<Record<string, Message[]>>({});
  const [typingUsersByConv, setTypingUsersByConv] = useState<Record<string, string[]>>({});
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [incomingConnectionRequests, setIncomingConnectionRequests] = useState<ConnectionRequestItem[]>([]);
  const [outgoingConnectionRequests, setOutgoingConnectionRequests] = useState<ConnectionRequestItem[]>([]);
  const [selectedBlouIdUsername, setSelectedBlouIdUsername] = useState<string | null>(null);
  const [isInspectingChatProfile, setIsInspectingChatProfile] = useState(false);
  const [pendingLiveId, setPendingLiveId] = useState<string | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallPayload | null>(null);
  const [activeCall, setActiveCall] = useState<BlouContextValue['activeCall']>(null);
  const [appLocked, setAppLocked] = useState(false);
  const [authInitializing, setAuthInitializing] = useState(true);

  const activeConversationIdRef = useRef<string | null>(null);
  activeConversationIdRef.current = activeConversationId;

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const wsSignalListeners = useRef<Set<(event: string, payload: any) => void>>(new Set());
  const outboxRef = useRef<OutboxItem[]>(outbox);
  outboxRef.current = outbox;
  const typingTimersRef = useRef<Map<string, number>>(new Map());

  const clearAllTypingIndicators = useCallback(() => {
    for (const timerId of typingTimersRef.current.values()) {
      clearTimeout(timerId);
    }
    typingTimersRef.current.clear();
    setTypingUsersByConv({});
  }, []);

  const clearTypingUser = useCallback((conversationId: string, typerId: string) => {
    const key = `${conversationId}:${typerId}`;
    const existingTimer = typingTimersRef.current.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
      typingTimersRef.current.delete(key);
    }
    setTypingUsersByConv((prev) => {
      const list = prev[conversationId];
      if (!list || !list.includes(typerId)) return prev;
      const nextList = list.filter((id) => id !== typerId);
      if (nextList.length === 0) {
        const { [conversationId]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [conversationId]: nextList };
    });
  }, []);

  const markTypingUser = useCallback(
    (conversationId: string, typerId: string) => {
      const key = `${conversationId}:${typerId}`;
      const existingTimer = typingTimersRef.current.get(key);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }
      const timerId = window.setTimeout(() => {
        clearTypingUser(conversationId, typerId);
      }, 5500);
      typingTimersRef.current.set(key, timerId);

      setTypingUsersByConv((prev) => {
        const cur = prev[conversationId] || [];
        if (cur.includes(typerId)) return prev;
        return { ...prev, [conversationId]: [...cur, typerId] };
      });
    },
    [clearTypingUser]
  );

  useEffect(() => {
    if (!user?.id) return;
    setOutbox(readStoredOutbox(user.id));
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    writeStoredOutbox(user.id, outbox);
  }, [user?.id, outbox]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(PREF_THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(PREF_LANG_KEY, language);
  }, [language]);

  // Deep link handling (?blou_id=... or ?live=...)
  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const blouId = params.get('blou_id');
    const liveId = params.get('live');
    if (blouId) {
      setSelectedBlouIdUsername(blouId.replace(/^@+/, ''));
    } else if (liveId) {
      setPendingLiveId(liveId);
      setActiveSection('live');
    }
  }, [user]);

  const sendWsEvent = useCallback((event: string, payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event, payload }));
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    if (!getMemoryAuthToken()) return;
    try {
      const data = await apiFetch<{ conversations: Conversation[] }>('/api/conversations');
      if (Array.isArray(data.conversations)) {
        setConversations((prev) => {
          if (data.conversations.length === 0 && prev.length > 0) {
            return prev;
          }
          return data.conversations;
        });
      }
    } catch {
      // ignore transient refresh errors
    }
  }, []);

  const refreshCircles = useCallback(async (q?: string) => {
    if (!getMemoryAuthToken()) return;
    const url = q?.trim() ? `/api/circles?q=${encodeURIComponent(q.trim())}` : '/api/circles';
    const data = await apiFetch<{ circles: Circle[] }>(url);
    setCircles(data.circles);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!getMemoryAuthToken()) return;
    const data = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
    setNotifications(data.notifications);
  }, []);

  const refreshCalls = useCallback(async () => {
    if (!getMemoryAuthToken()) return;
    const data = await apiFetch<{ calls: CallRecord[] }>('/api/calls');
    setCalls(data.calls);
  }, []);

  const refreshConnectionRequests = useCallback(async () => {
    if (!getMemoryAuthToken()) return;
    const data = await apiFetch<{
      incoming: ConnectionRequestItem[];
      outgoing: ConnectionRequestItem[];
    }>('/api/connections/requests');
    setIncomingConnectionRequests(data.incoming || []);
    setOutgoingConnectionRequests(data.outgoing || []);
  }, []);

  // Restore session on mount if token exists
  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        const token = await ensureTokenLoaded();
        if (!token) {
          if (!cancelled) setAuthInitializing(false);
          return;
        }
        const data = await apiFetch<{ user: UserProfile; settings: UserSettings }>('/api/auth/me');
        if (!cancelled && data.user && data.settings) {
          setUser(data.user);
          setSettings(data.settings);
          if (localStorage.getItem(PREF_THEME_KEY)) {
            // Respect user's local preference
          } else if (data.settings.theme) {
            setTheme(data.settings.theme);
          }
          setLanguage(data.settings.language);
          if (data.settings.appLockPinHash) {
            setAppLocked(true);
          }
          setActiveSection('chats');
          refreshConversations().catch(() => {});
          refreshCircles().catch(() => {});
          refreshNotifications().catch(() => {});
          refreshCalls().catch(() => {});
          refreshConnectionRequests().catch(() => {});
        }
      } catch (err: any) {
        // Only clear session on explicit 401 Unauthorized or 403 Forbidden.
        // Network errors, timeouts, or 5xx server errors must NEVER log out the user.
        if (err?.status === 401 || err?.status === 403) {
          await setMemoryAuthToken(null);
        }
      } finally {
        if (!cancelled) setAuthInitializing(false);
      }
    };
    restoreSession();
    return () => {
      cancelled = true;
    };
  }, [refreshConversations, refreshCircles, refreshNotifications, refreshCalls, refreshConnectionRequests]);

  const loadMessages = useCallback(async (conversationId: string, before?: string) => {
    const url = before
      ? `/api/conversations/${conversationId}/messages?limit=40&before=${encodeURIComponent(before)}`
      : `/api/conversations/${conversationId}/messages?limit=40`;
    const data = await apiFetch<{ messages: Message[]; pinnedMessages: Message[]; hasMore: boolean }>(url);
    setMessagesByConv((prev) => {
      const existing = prev[conversationId] || [];
      if (before) {
        const existingIds = new Set(existing.map((m) => m.id));
        const older = data.messages.filter((m) => !existingIds.has(m.id));
        return { ...prev, [conversationId]: [...older, ...existing] };
      }
      const fetchedIds = new Set(data.messages.map((m) => m.id));
      const fetchedClientIds = new Set(
        data.messages.map((m) => m.clientMessageId).filter((cid): cid is string => Boolean(cid))
      );
      const earliestFetchedAt = data.messages[0]?.createdAt;
      const preservedOlder = earliestFetchedAt
        ? existing.filter((m) => !fetchedIds.has(m.id) && m.createdAt < earliestFetchedAt && !m.id.startsWith('temp-'))
        : [];
      const preservedPending = existing.filter(
        (m) => m.id.startsWith('temp-') && (!m.clientMessageId || !fetchedClientIds.has(m.clientMessageId))
      );
      const merged = [...preservedOlder, ...data.messages, ...preservedPending].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt)
      );
      return { ...prev, [conversationId]: merged };
    });
    setPinnedByConv((prev) => ({ ...prev, [conversationId]: data.pinnedMessages }));
    return data.hasMore;
  }, []);

  const flushOutbox = useCallback(async () => {
    const queue = [...outboxRef.current];
    if (!queue.length || !getMemoryAuthToken()) return;
    let flushedAny = false;
    for (const item of queue) {
      try {
        const res = await apiFetch<{ message: Message }>(`/api/conversations/${item.conversationId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            clientMessageId: item.clientMessageId,
            type: item.type,
            content: item.content,
            replyToId: item.replyToId,
            attachments: item.attachments,
          }),
        });
        flushedAny = true;
        setOutbox((prev) => prev.filter((o) => o.clientMessageId !== item.clientMessageId));
        setMessagesByConv((prev) => {
          const list = prev[item.conversationId] || [];
          const hasMatch = list.some((m) => m.id === res.message.id || m.clientMessageId === item.clientMessageId);
          return {
            ...prev,
            [item.conversationId]: hasMatch
              ? list.map((m) =>
                  m.id === res.message.id || m.clientMessageId === item.clientMessageId ? res.message : m
                )
              : [...list, res.message],
          };
        });
      } catch (err: any) {
        if (!isTransientSendError(err)) {
          // Permanent server rejection (e.g. 403/400): drop from queue so subsequent messages aren't blocked
          setOutbox((prev) => prev.filter((o) => o.clientMessageId !== item.clientMessageId));
          continue;
        }
        break;
      }
    }
    if (flushedAny) {
      refreshConversations().catch(() => {});
    }
  }, [refreshConversations]);

  // WebSocket lifecycle with auto-reconnect
  useEffect(() => {
    if (!user) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let cancelled = false;
    let attempt = 0;

    const connect = () => {
      const token = getMemoryAuthToken();
      if (!token || cancelled) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      const ws = new WebSocket(getWsUrl(token));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnectionState('online');
        flushOutbox();
        refreshConversations().catch(() => {});
        if (activeConversationIdRef.current) {
          loadMessages(activeConversationIdRef.current).catch(() => {});
        }
      };

      ws.onmessage = (evt) => {
        try {
          const { event, payload } = JSON.parse(evt.data) as { event: string; payload: any };

          for (const listener of wsSignalListeners.current) {
            listener(event, payload);
          }

          if (event === 'message:new') {
            const msg = payload as Message;
            clearTypingUser(msg.conversationId, msg.senderId);
            setMessagesByConv((prev) => {
              const list = prev[msg.conversationId] || [];
              if (list.some((m) => m.id === msg.id || (msg.clientMessageId && m.clientMessageId === msg.clientMessageId))) {
                return {
                  ...prev,
                  [msg.conversationId]: list.map((m) =>
                    m.id === msg.id || (msg.clientMessageId && m.clientMessageId === msg.clientMessageId) ? msg : m
                  ),
                };
              }
              return { ...prev, [msg.conversationId]: [...list, msg] };
            });
            if (activeConversationIdRef.current === msg.conversationId && typeof document !== 'undefined' && document.visibilityState === 'visible') {
              apiFetch(`/api/conversations/${msg.conversationId}/read`, { method: 'POST' })
                .then(() => refreshConversations())
                .catch(() => {});
            } else {
              refreshConversations().catch(() => {});
            }
          } else if (event === 'message:updated') {
            const msg = payload as Message;
            setMessagesByConv((prev) => ({
              ...prev,
              [msg.conversationId]: (prev[msg.conversationId] || []).map((m) => (m.id === msg.id ? msg : m)),
            }));
          } else if (event === 'message:deleted') {
            const { messageId, conversationId } = payload;
            setMessagesByConv((prev) => ({
              ...prev,
              [conversationId]: (prev[conversationId] || []).map((m) =>
                m.id === messageId ? { ...m, isDeletedForAll: true, content: '', attachments: [] } : m
              ),
            }));
          } else if (event === 'message:reaction') {
            const { messageId, conversationId, reactions } = payload;
            setMessagesByConv((prev) => ({
              ...prev,
              [conversationId]: (prev[conversationId] || []).map((m) =>
                m.id === messageId ? { ...m, reactions } : m
              ),
            }));
          } else if (event === 'message:receipt') {
            const { conversationId, messageId, userId: readerId, status } = payload;
            setMessagesByConv((prev) => ({
              ...prev,
              [conversationId]: (prev[conversationId] || []).map((m) => {
                if (m.id !== messageId) return m;
                return {
                  ...m,
                  status: status === 'read' ? 'read' : m.status === 'read' ? 'read' : status,
                  receipts: m.receipts.map((r) => (r.userId === readerId ? { ...r, status } : r)),
                };
              }),
            }));
          } else if (event === 'message:pinned') {
            loadMessages(payload.conversationId).catch(() => {});
          } else if (event === 'conversation:new') {
            refreshConversations().catch(() => {});
          } else if (event === 'typing:start') {
            const { conversationId, userId: typerId } = payload;
            if (conversationId && typerId && typerId !== user.id) {
              markTypingUser(conversationId, typerId);
            }
          } else if (event === 'typing:stop') {
            const { conversationId, userId: typerId } = payload;
            if (conversationId && typerId) {
              clearTypingUser(conversationId, typerId);
            }
          } else if (event === 'presence:update') {
            const { userId: peerId, isOnline, lastSeenAt } = payload;
            if (!isOnline && peerId) {
              for (const key of Array.from(typingTimersRef.current.keys())) {
                if (key.endsWith(`:${peerId}`)) {
                  const [convId] = key.split(':');
                  clearTypingUser(convId, peerId);
                }
              }
              setTypingUsersByConv((prev) => {
                let changed = false;
                const next: Record<string, string[]> = {};
                for (const [convId, ids] of Object.entries(prev)) {
                  if (ids.includes(peerId)) {
                    changed = true;
                    const filtered = ids.filter((id) => id !== peerId);
                    if (filtered.length > 0) next[convId] = filtered;
                  } else {
                    next[convId] = ids;
                  }
                }
                return changed ? next : prev;
              });
            }
            setConversations((prev) =>
              prev.map((c) => ({
                ...c,
                members: c.members.map((m) =>
                  m.userId === peerId ? { ...m, profile: { ...m.profile, isOnline, lastSeenAt } } : m
                ),
              }))
            );
          } else if (event === 'notification:new') {
            const notif = payload as NotificationItem;
            setNotifications((prev) => [notif, ...prev]);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
              new Notification(notif.title, {
                body: notif.body,
                icon: '/assets/aistudio/IMG-20261207-WA7262_a28b63e5.jpg',
              });
            }
          } else if (event === 'call:incoming') {
            setIncomingCall(payload as IncomingCallPayload);
          } else if (event === 'connection:request' || event === 'connection:updated') {
            refreshConnectionRequests().catch(() => {});
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        clearAllTypingIndicators();
        if (cancelled) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(1000 * Math.pow(2, attempt), 15000);
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    const handleOnline = () => {
      setConnectionState('reconnecting');
      connect();
    };
    const handleOffline = () => {
      clearAllTypingIndicators();
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      clearAllTypingIndicators();
      wsRef.current?.close();
    };
  }, [user, flushOutbox, refreshConversations, loadMessages, markTypingUser, clearTypingUser, clearAllTypingIndicators]);

  const completeLogin = useCallback((token: string, nextUser: UserProfile, nextSettings: UserSettings) => {
    setMemoryAuthToken(token);
    setUser(nextUser);
    setSettings(nextSettings);
    setActiveSection('chats');
    setTheme(nextSettings.theme);
    setLanguage(nextSettings.language);
    if (nextSettings.appLockPinHash) {
      setAppLocked(true);
    }
      refreshConversations().catch(() => {});
      refreshCircles().catch(() => {});
      refreshNotifications().catch(() => {});
      refreshCalls().catch(() => {});
      refreshConnectionRequests().catch(() => {});
    },
    [refreshConversations, refreshCircles, refreshNotifications, refreshCalls, refreshConnectionRequests]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setMemoryAuthToken(null);
    setUser(null);
    setSettings(null);
    setConversations([]);
    setMessagesByConv({});
    setOutbox([]);
    clearAllTypingIndicators();
    setActiveConversationId(null);
    setCircles([]);
    setNotifications([]);
    setIncomingConnectionRequests([]);
    setOutgoingConnectionRequests([]);
    setActiveCall(null);
    setIncomingCall(null);
  }, [clearAllTypingIndicators]);

  const refreshSettings = useCallback(async (patch: Partial<UserSettings> & { appLockPin?: string | null }) => {
    const res = await apiFetch<{ settings: UserSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setSettings(res.settings);
    if (res.settings.theme) setTheme(res.settings.theme);
    if (res.settings.language) setLanguage(res.settings.language);
  }, []);

  const updateTheme = useCallback(
    async (next: 'light' | 'dark') => {
      setTheme(next);
      if (getMemoryAuthToken()) {
        await refreshSettings({ theme: next });
      }
    },
    [refreshSettings]
  );

  const updateLanguage = useCallback(
    async (lang: LanguageCode) => {
      setLanguage(lang);
      if (getMemoryAuthToken()) {
        await refreshSettings({ language: lang });
      }
    },
    [refreshSettings]
  );

  const sendMessage = useCallback(
    async (
      conversationId: string,
      payload: {
        type?: Message['type'];
        content: string;
        replyToId?: string | null;
        forwardedFromId?: string | null;
        attachments?: OutboxItem['attachments'];
      }
    ) => {
      if (!user) return;
      const clientMessageId = crypto.randomUUID();
      const now = new Date().toISOString();

      const optimistic: Message = {
        id: `temp-${clientMessageId}`,
        clientMessageId,
        conversationId,
        senderId: user.id,
        senderName: `${user.firstName} ${user.lastName}`.trim(),
        senderUsername: user.username,
        senderAvatar: user.avatarUrl,
        type: payload.type || 'text',
        content: payload.content,
        replyToId: payload.replyToId,
        forwardedFromId: payload.forwardedFromId,
        isEdited: false,
        isDeletedForAll: false,
        isPinned: false,
        status: 'pending',
        attachments: (payload.attachments || []).map((a, idx) => ({
          id: `att-${idx}`,
          messageId: `temp-${clientMessageId}`,
          ...a,
        })),
        reactions: [],
        receipts: [],
        createdAt: now,
        updatedAt: now,
      };

      setMessagesByConv((prev) => ({
        ...prev,
        [conversationId]: [...(prev[conversationId] || []), optimistic],
      }));

      if (!navigator.onLine) {
        setOutbox((prev) => [
          ...prev,
          {
            clientMessageId,
            conversationId,
            type: payload.type || 'text',
            content: payload.content,
            replyToId: payload.replyToId,
            attachments: payload.attachments,
            createdAt: now,
          },
        ]);
        return;
      }

      try {
        const res = await apiFetch<{ message: Message }>(`/api/conversations/${conversationId}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            clientMessageId,
            ...payload,
          }),
        });
        setMessagesByConv((prev) => ({
          ...prev,
          [conversationId]: (prev[conversationId] || []).map((m) =>
            m.clientMessageId === clientMessageId ? res.message : m
          ),
        }));
        refreshConversations().catch(() => {});
      } catch (err: any) {
        if (!isTransientSendError(err)) {
          setMessagesByConv((prev) => ({
            ...prev,
            [conversationId]: (prev[conversationId] || []).filter((m) => m.clientMessageId !== clientMessageId),
          }));
          throw err;
        }
        setOutbox((prev) => [
          ...prev,
          {
            clientMessageId,
            conversationId,
            type: payload.type || 'text',
            content: payload.content,
            replyToId: payload.replyToId,
            attachments: payload.attachments,
            createdAt: now,
          },
        ]);
      }
    },
    [user, refreshConversations]
  );

  const openDirectChat = useCallback(
    async (targetUserId: string) => {
      const res = await apiFetch<{ conversation: Conversation }>('/api/conversations/direct', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      await refreshConversations();
      setActiveConversationId(res.conversation.id);
      setActiveSection('chats');
      return res.conversation;
    },
    [refreshConversations]
  );

  const markConversationRead = useCallback(
    async (convId: string) => {
      // Optimistically zero out unreadCount for this conversation
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c))
      );
      try {
        await apiFetch(`/api/conversations/${convId}/read`, { method: 'POST' });
        await refreshConversations();
      } catch {
        // ignore
      }
    },
    [refreshConversations]
  );

  useEffect(() => {
    if (!user) return;
    const onSync = () => {
      flushOutbox();
      refreshConversations().catch(() => {});
      refreshNotifications().catch(() => {});
      if (activeConversationIdRef.current) {
        loadMessages(activeConversationIdRef.current).catch(() => {});
      }
    };
    window.addEventListener('focus', onSync);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onSync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onSync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, flushOutbox, refreshConversations, refreshNotifications, loadMessages]);

  return (
    <BlouContext.Provider
      value={{
        user,
        settings,
        theme,
        language,
        t: TRANSLATIONS[language],
        activeSection,
        setActiveSection,
        connectionState,
        conversations,
        activeConversationId,
        setActiveConversationId,
        messagesByConv,
        pinnedByConv,
        typingUsersByConv,
        outbox,
        circles,
        notifications,
        calls,
        incomingConnectionRequests,
        outgoingConnectionRequests,
        selectedBlouIdUsername,
        setSelectedBlouIdUsername,
        isInspectingChatProfile,
        setIsInspectingChatProfile,
        pendingLiveId,
        setPendingLiveId,
        incomingCall,
        setIncomingCall,
        activeCall,
        setActiveCall,
        appLocked,
        setAppLocked,
        wsRef,
        completeLogin,
        logout,
        updateTheme,
        updateLanguage,
        refreshSettings,
        refreshProfile: setUser,
        refreshConversations,
        loadMessages,
        sendMessage,
        openDirectChat,
        refreshCircles,
        refreshNotifications,
        refreshCalls,
        refreshConnectionRequests,
        sendWsEvent,
        wsSignalListeners,
        authInitializing,
        markConversationRead,
      }}
    >
      {children}
    </BlouContext.Provider>
  );
}

export function useBlou() {
  const ctx = useContext(BlouContext);
  if (!ctx) throw new Error('useBlou must be used inside BlouProvider');
  return ctx;
}
