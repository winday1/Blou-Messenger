import type { LiveComment, LiveReactionEmoji } from '../../types/blou';
import { apiFetch } from '../api';
import { subscribeLiveSupabaseChannel, type LiveRealtimeCallbacks } from './supabaseRealtime';

export const LIVE_REACTIONS: LiveReactionEmoji[] = ['❤️', '🔥', '👏', '😮', '😂', '🙌'];

export const LiveCommentService = {
  async listComments(liveId: string): Promise<LiveComment[]> {
    const res = await apiFetch<{ comments: LiveComment[] }>(`/api/live/sessions/${liveId}/comments`);
    return res.comments;
  },

  async sendComment(liveId: string, content: string): Promise<LiveComment> {
    const res = await apiFetch<{ comment: LiveComment }>(`/api/live/sessions/${liveId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    return res.comment;
  },

  async togglePinComment(liveId: string, commentId: string): Promise<LiveComment> {
    const res = await apiFetch<{ comment: LiveComment }>(
      `/api/live/sessions/${liveId}/comments/${commentId}/pin`,
      { method: 'PATCH' }
    );
    return res.comment;
  },

  async deleteComment(liveId: string, commentId: string): Promise<void> {
    await apiFetch(`/api/live/sessions/${liveId}/comments/${commentId}`, {
      method: 'DELETE',
    });
  },

  async sendReaction(
    liveId: string,
    reaction: LiveReactionEmoji
  ): Promise<{ id: string; liveId: string; userId: string; reaction: LiveReactionEmoji; counts: Record<string, number>; createdAt: string }> {
    return apiFetch(`/api/live/sessions/${liveId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ reaction }),
    });
  },

  subscribeSupabaseRealtime(liveId: string, callbacks: LiveRealtimeCallbacks): () => void {
    return subscribeLiveSupabaseChannel(liveId, callbacks);
  },
};
