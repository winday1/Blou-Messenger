import { Bell, MessageCircle, Orbit, Radio, User, WifiOff } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { apiFetch } from '../services/api';
import type { NavSection } from '../types/blou';
import { Avatar } from './Avatar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    t,
    activeSection,
    setActiveSection,
    connectionState,
    conversations,
    activeConversationId,
    notifications,
    refreshNotifications,
    outbox,
    setActiveConversationId,
    setPendingLiveId,
    setSelectedBlouIdUsername,
    isInspectingChatProfile,
    refreshConnectionRequests,
  } = useBlou();

  const [showNotifPanel, setShowNotifPanel] = useState(false);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;
  const isImmersivePrivateChat =
    activeSection === 'chats' &&
    Boolean(activeConversationId) &&
    !isInspectingChatProfile &&
    (!activeConversation || activeConversation.type === 'direct');

  useEffect(() => {
    const syncViewportHeight = () => {
      const vv = window.visualViewport;
      if (vv) {
        document.documentElement.style.setProperty('--app-viewport-height', `${Math.round(vv.height)}px`);
        if (vv.offsetTop > 0) {
          window.scrollTo(0, 0);
        }
      } else {
        document.documentElement.style.setProperty('--app-viewport-height', `${window.innerHeight}px`);
      }
    };

    syncViewportHeight();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewportHeight);
    vv?.addEventListener('scroll', syncViewportHeight);
    window.addEventListener('resize', syncViewportHeight);
    return () => {
      vv?.removeEventListener('resize', syncViewportHeight);
      vv?.removeEventListener('scroll', syncViewportHeight);
      window.removeEventListener('resize', syncViewportHeight);
      document.documentElement.style.removeProperty('--app-viewport-height');
    };
  }, []);

  const unreadChatsCount = conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
  const unreadNotifsCount = notifications.filter((n) => !n.isRead).length;

  const navItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'chats', label: t.nav.chats, icon: MessageCircle, badge: unreadChatsCount },
    { id: 'circles', label: t.nav.circles, icon: Orbit },
    { id: 'live', label: t.nav.live, icon: Radio },
    { id: 'profile', label: t.nav.profile, icon: User },
  ];

  const handleOpenNotifPanel = async () => {
    const next = !showNotifPanel;
    setShowNotifPanel(next);
    if (next && unreadNotifsCount > 0) {
      await apiFetch('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
      refreshNotifications().catch(() => {});
    }
  };

  return (
    <div className="h-[var(--app-viewport-height,100dvh)] w-full flex flex-col bg-white dark:bg-[#080808] text-[#080808] dark:text-white overflow-hidden">
      {/* FIXED TOP HEADER — hidden in immersive private chat */}
      {!isImmersivePrivateChat && (
        <header className="shrink-0 h-13 pt-safe px-3 md:px-5 border-b border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] z-30 grid grid-cols-3 items-center">
        <div className="flex items-center gap-2 min-w-0">
          {connectionState !== 'online' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 truncate">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {connectionState === 'offline' ? t.chats.offline : t.chats.reconnecting}
              </span>
            </span>
          )}
          {outbox.length > 0 && (
            <span className="text-[11px] font-mono-tabular text-[#8A8A8A] truncate">
              {outbox.length} {t.chats.offlineQueue}
            </span>
          )}
        </div>

        <div className="flex items-center justify-center">
          <span className="font-billabong text-[30px] leading-none text-[#080808] dark:text-white select-none">
            BLOU
          </span>
        </div>

        <div className="flex items-center justify-end gap-1.5">
          <div className="relative">
            <button
              type="button"
              onClick={handleOpenNotifPanel}
              aria-label={t.profile.notifications}
              className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-[10px] font-mono-tabular font-semibold flex items-center justify-center">
                  {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                </span>
              )}
            </button>

            {showNotifPanel && (
              <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-xl bg-white dark:bg-[#121212] border border-[#EAEAEA] dark:border-[#242424] shadow-lg z-50 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between">
                  <span className="text-xs font-semibold">{t.profile.notifications}</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifPanel(false)}
                    className="text-xs text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white"
                  >
                    {t.common.close}
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-[#EAEAEA] dark:divide-[#242424]">
                  {notifications.length === 0 ? (
                    <p className="p-4 text-xs text-[#8A8A8A] text-center">Aucune notification.</p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setShowNotifPanel(false);
                          if ((n.type === 'message' || n.type === 'voice' || n.type === 'reaction') && n.referenceId) {
                            setActiveConversationId(n.referenceId);
                            setActiveSection('chats');
                          } else if (n.type === 'connection_request' || n.type === 'connection_accepted') {
                            if (n.referenceId) setSelectedBlouIdUsername(n.referenceId);
                            refreshConnectionRequests().catch(() => {});
                            setActiveSection('chats');
                          } else if (n.type === 'circle_invite' || n.type === 'circle_member') {
                            setActiveSection('circles');
                          } else if (
                            n.type === 'live_invite' ||
                            n.type === 'live_started' ||
                            n.type === 'live_scheduled'
                          ) {
                            if (n.referenceId) setPendingLiveId(n.referenceId);
                            setActiveSection('live');
                          }
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-[#F5F5F5] dark:hover:bg-[#1A1A1A] transition-colors"
                      >
                        <p className="text-xs font-semibold truncate">{n.title}</p>
                        <p className="text-xs text-[#8A8A8A] truncate mt-0.5">{n.body}</p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {user && (
            <button
              type="button"
              onClick={() => {
                setShowNotifPanel(false);
                setActiveSection('profile');
              }}
              aria-label={t.nav.profile}
              title={`${user.firstName} ${user.lastName}`}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors shrink-0"
            >
              <span
                className={`inline-flex rounded-full transition-shadow ${
                  activeSection === 'profile'
                    ? 'ring-2 ring-[#080808] dark:ring-white ring-offset-1 ring-offset-white dark:ring-offset-[#080808]'
                    : ''
                }`}
              >
                <Avatar
                  src={user.avatarUrl}
                  name={`${user.firstName} ${user.lastName}`}
                  size="xs"
                  isOnline={connectionState === 'online'}
                />
              </span>
            </button>
          )}
        </div>
        </header>
      )}

      {/* BODY: Desktop Fixed Left Sidebar + Independent Scrollable Content Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Sidebar (hidden on mobile) */}
        <aside className="hidden md:flex flex-col justify-between w-56 shrink-0 border-r border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] py-4 px-3">
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808]'
                      : 'text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white hover:bg-[#F5F5F5] dark:hover:bg-[#141414]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="whitespace-nowrap">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`text-[11px] font-mono-tabular font-bold px-1.5 py-0.5 rounded-full ${
                        active
                          ? 'bg-white text-[#080808] dark:bg-[#080808] dark:text-white'
                          : 'bg-[#080808] text-white dark:bg-black dark:text-white dark:border dark:border-neutral-700'
                      }`}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {user && (
            <button
              type="button"
              onClick={() => setActiveSection('profile')}
              className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] text-left transition-colors"
            >
              <Avatar src={user.avatarUrl} name={`${user.firstName} ${user.lastName}`} size="sm" isOnline />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">
                  {user.firstName} {user.lastName}
                </p>
                <p className="text-[11px] text-[#8A8A8A] font-mono-tabular truncate">@{user.username}</p>
              </div>
            </button>
          )}
        </aside>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-[#080808]">
          {children}
        </main>
      </div>

      {/* MOBILE FIXED BOTTOM BAR (hidden on desktop and hidden in immersive private chat) */}
      {!isImmersivePrivateChat && (
        <nav className="md:hidden shrink-0 border-t border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808] pb-safe z-30">
        <div className="grid grid-cols-4 h-14">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const isChats = item.id === 'chats';
            const count = isChats ? unreadChatsCount : 0;
            const badgeLabel = count > 99 ? '99+' : `${count}`;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  active ? 'text-[#080808] dark:text-white' : 'text-[#8A8A8A]'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  <Icon className="w-5 h-5 shrink-0" />
                  {isChats && count > 0 && (
                    <span
                      aria-label={`${badgeLabel} messages non lus`}
                      className={`absolute -top-1.5 -right-2.5 h-4 px-1 rounded-full bg-[#080808] text-white text-[10px] font-mono-tabular font-bold flex items-center justify-center leading-none border border-white/20 dark:border-neutral-700 shadow-sm pointer-events-none select-none ${
                        count > 9 ? 'min-w-[20px]' : 'min-w-[16px]'
                      }`}
                    >
                      {badgeLabel}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium truncate max-w-full px-1">{item.label}</span>
              </button>
            );
          })}
        </div>
        </nav>
      )}
    </div>
  );
}
