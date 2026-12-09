import type {
  LiveCategory,
  LiveMode,
  LiveOverviewPayload,
  LiveSession,
  LiveStatus,
  LiveStory,
  LiveUserBadge,
  LiveVisibility,
} from '../../types/blou';
import { apiFetch, uploadMediaFile } from '../api';
import type { StreamJoinTokenPayload } from './streamingProvider';

export interface CreateLivePayload {
  title: string;
  description?: string;
  category: LiveCategory;
  visibility: LiveVisibility;
  mode: LiveMode;
  coverUrl?: string | null;
  coverFile?: File | null;
  micEnabled: boolean;
  cameraEnabled: boolean;
  scheduledFor?: string | null;
  timezone?: string;
  startImmediately?: boolean;
}

export interface CreateStoryPayload {
  file?: File | null;
  mediaType?: 'image' | 'video' | 'text';
  caption?: string;
  bgStyle?: 'noir' | 'slate' | 'light';
}

export const LiveService = {
  async getOverview(params?: { q?: string; category?: string }): Promise<LiveOverviewPayload> {
    const searchParams = new URLSearchParams();
    if (params?.q?.trim()) searchParams.set('q', params.q.trim());
    if (params?.category && params.category !== 'all') searchParams.set('category', params.category);
    const qs = searchParams.toString();
    return apiFetch<LiveOverviewPayload>(`/api/live/overview${qs ? `?${qs}` : ''}`);
  },

  async getSession(liveId: string): Promise<LiveSession> {
    const res = await apiFetch<{ live: LiveSession }>(`/api/live/sessions/${liveId}`);
    return res.live;
  },

  async createSession(payload: CreateLivePayload): Promise<LiveSession> {
    let coverUrl = payload.coverUrl || null;
    if (payload.coverFile) {
      const uploaded = await uploadMediaFile(payload.coverFile);
      coverUrl = uploaded.url;
    }
    const res = await apiFetch<{ live: LiveSession }>('/api/live/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: payload.title,
        description: payload.description || '',
        category: payload.category,
        visibility: payload.visibility,
        mode: payload.mode,
        coverUrl,
        micEnabled: payload.micEnabled,
        cameraEnabled: payload.cameraEnabled,
        scheduledFor: payload.scheduledFor || null,
        timezone: payload.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        startImmediately: Boolean(payload.startImmediately),
      }),
    });
    return res.live;
  },

  async updateSession(
    liveId: string,
    patch: Partial<{
      title: string;
      description: string;
      category: LiveCategory;
      visibility: LiveVisibility;
      mode: LiveMode;
      micEnabled: boolean;
      cameraEnabled: boolean;
      coverUrl: string | null;
    }>
  ): Promise<LiveSession> {
    const res = await apiFetch<{ live: LiveSession }>(`/api/live/sessions/${liveId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.live;
  },

  async transitionStatus(liveId: string, status: LiveStatus): Promise<LiveSession> {
    const res = await apiFetch<{ live: LiveSession }>(`/api/live/sessions/${liveId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    return res.live;
  },

  async requestJoinToken(liveId: string): Promise<StreamJoinTokenPayload> {
    return apiFetch<StreamJoinTokenPayload>(`/api/live/sessions/${liveId}/token`, {
      method: 'POST',
    });
  },

  async joinViewer(liveId: string): Promise<number> {
    const res = await apiFetch<{ viewerCount: number }>(`/api/live/sessions/${liveId}/viewers/join`, {
      method: 'POST',
    });
    return res.viewerCount;
  },

  async heartbeatViewer(liveId: string): Promise<number> {
    const res = await apiFetch<{ viewerCount: number }>(`/api/live/sessions/${liveId}/viewers/heartbeat`, {
      method: 'POST',
    });
    return res.viewerCount;
  },

  async leaveViewer(liveId: string): Promise<number> {
    const res = await apiFetch<{ viewerCount: number }>(`/api/live/sessions/${liveId}/viewers/leave`, {
      method: 'POST',
    });
    return res.viewerCount;
  },

  async toggleFollowCreator(creatorId: string): Promise<{ isFollowing: boolean; followerCount: number }> {
    return apiFetch<{ isFollowing: boolean; followerCount: number }>(
      `/api/live/creators/${creatorId}/follow`,
      { method: 'POST' }
    );
  },

  async reportLive(liveId: string, reason: string, details?: string): Promise<void> {
    await apiFetch(`/api/live/sessions/${liveId}/reports`, {
      method: 'POST',
      body: JSON.stringify({ reason, details: details || null }),
    });
  },

  async toggleScheduleReminder(liveId: string): Promise<{ hasReminder: boolean; reminderCount: number }> {
    return apiFetch<{ hasReminder: boolean; reminderCount: number }>(
      `/api/live/sessions/${liveId}/reminder`,
      { method: 'POST' }
    );
  },

  async sendCheer(
    liveId: string,
    points: 10 | 25 | 50 | 100 = 10,
    label = '★'
  ): Promise<{
    id: string;
    liveId: string;
    senderId: string;
    senderName: string;
    points: number;
    label: string;
    cheerTotal: number;
    creatorBadge: LiveUserBadge;
  }> {
    return apiFetch(`/api/live/sessions/${liveId}/cheers`, {
      method: 'POST',
      body: JSON.stringify({ points, label }),
    });
  },

  async listStories(): Promise<LiveStory[]> {
    const res = await apiFetch<{ stories: LiveStory[] }>('/api/live/stories');
    return res.stories;
  },

  async createStory(payload: CreateStoryPayload): Promise<LiveStory> {
    let mediaUrl: string | null = null;
    let mediaType: 'image' | 'video' | 'text' = payload.mediaType || 'image';

    if (payload.file) {
      const uploaded = await uploadMediaFile(payload.file);
      mediaUrl = uploaded.url;
      mediaType = uploaded.mimeType.startsWith('video/') ? 'video' : 'image';
    } else {
      mediaType = 'text';
    }

    const res = await apiFetch<{ story: LiveStory }>('/api/live/stories', {
      method: 'POST',
      body: JSON.stringify({
        mediaUrl,
        mediaType,
        caption: payload.caption || '',
        bgStyle: payload.bgStyle || 'noir',
      }),
    });
    return res.story;
  },

  async viewStory(storyId: string): Promise<{ isViewed: boolean; viewCount: number }> {
    return apiFetch(`/api/live/stories/${storyId}/view`, { method: 'POST' });
  },

  async likeStory(storyId: string): Promise<{ isLiked: boolean; likesCount: number }> {
    return apiFetch(`/api/live/stories/${storyId}/like`, { method: 'POST' });
  },

  async deleteStory(storyId: string): Promise<void> {
    await apiFetch(`/api/live/stories/${storyId}`, { method: 'DELETE' });
  },
};

