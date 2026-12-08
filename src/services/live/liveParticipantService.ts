import type { LiveInvitation, LiveSession } from '../../types/blou';
import { apiFetch } from '../api';

export const LiveParticipantService = {
  async sendInvitation(
    liveId: string,
    payload: {
      username?: string;
      inviteeId?: string;
      role?: 'cohost' | 'guest';
      canPublishAudio?: boolean;
      canPublishVideo?: boolean;
      message?: string;
    }
  ): Promise<{ invitation: LiveInvitation; live: LiveSession }> {
    return apiFetch<{ invitation: LiveInvitation; live: LiveSession }>(
      `/api/live/sessions/${liveId}/invitations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async respondToInvitation(
    invitationId: string,
    action: 'accept' | 'decline'
  ): Promise<{ status: 'accepted' | 'declined'; live: LiveSession }> {
    return apiFetch<{ status: 'accepted' | 'declined'; live: LiveSession }>(
      `/api/live/invitations/${invitationId}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    );
  },

  async updatePermissions(
    liveId: string,
    userId: string,
    patch: Partial<{
      role: 'cohost' | 'guest';
      canPublishAudio: boolean;
      canPublishVideo: boolean;
      isMuted: boolean;
      isCameraOff: boolean;
    }>
  ): Promise<LiveSession> {
    const res = await apiFetch<{ live: LiveSession }>(
      `/api/live/sessions/${liveId}/participants/${userId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    return res.live;
  },

  async removeOrLeaveParticipant(liveId: string, userId: string): Promise<LiveSession> {
    const res = await apiFetch<{ live: LiveSession }>(
      `/api/live/sessions/${liveId}/participants/${userId}`,
      {
        method: 'DELETE',
      }
    );
    return res.live;
  },
};
