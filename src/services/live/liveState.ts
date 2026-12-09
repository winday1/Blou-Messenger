import type {
  DiscoverCreator,
  LiveComment,
  LiveInvitation,
  LiveOverviewPayload,
  LiveParticipant,
  LiveSession,
  LiveStatus,
} from '../../types/blou';

export const LIVE_STATUS_FLOW: Record<LiveStatus, LiveStatus[]> = {
  PREPARING: ['LIVE', 'SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['LIVE', 'PREPARING', 'CANCELLED'],
  LIVE: ['PAUSED', 'ENDED'],
  PAUSED: ['LIVE', 'ENDED'],
  ENDED: [],
  CANCELLED: [],
};

export function canTransitionLiveStatus(from: LiveStatus, to: LiveStatus): boolean {
  return LIVE_STATUS_FLOW[from]?.includes(to) ?? false;
}

export function isLiveActiveStatus(status: LiveStatus): boolean {
  return status === 'LIVE' || status === 'PAUSED';
}

export interface LiveWorkspaceState {
  overview: LiveOverviewPayload;
  loadingOverview: boolean;
  currentSession: LiveSession | null;
  comments: LiveComment[];
  recentReactions: Array<{ id: string; reaction: string; userId: string; createdAt: string }>;
  error: string | null;
}

export const INITIAL_LIVE_STATE: LiveWorkspaceState = {
  overview: {
    activeLives: [],
    popularLives: [],
    scheduledLives: [],
    discoverCreators: [],
    mySessions: [],
    myInvitations: [],
    stories: [],
    myBadge: null,
  },
  loadingOverview: false,
  currentSession: null,
  comments: [],
  recentReactions: [],
  error: null,
};

export type LiveStateAction =
  | { type: 'SET_LOADING_OVERVIEW'; loading: boolean }
  | { type: 'SET_ERROR'; error: string | null }
  | { type: 'SET_OVERVIEW'; overview: LiveOverviewPayload }
  | { type: 'SET_SESSION'; session: LiveSession | null }
  | { type: 'PATCH_SESSION_STATUS'; liveId: string; status: LiveStatus; startedAt?: string | null; endedAt?: string | null }
  | { type: 'PATCH_VIEWER_COUNT'; liveId: string; viewerCount: number }
  | { type: 'PATCH_PARTICIPANTS'; liveId: string; participants: LiveParticipant[] }
  | { type: 'SET_COMMENTS'; comments: LiveComment[] }
  | { type: 'UPSERT_COMMENT'; comment: LiveComment }
  | { type: 'REMOVE_COMMENT'; commentId: string }
  | { type: 'PUSH_REACTION'; liveId: string; reactionEvent: { id: string; reaction: string; userId: string; createdAt: string }; counts: Record<string, number> }
  | { type: 'ADD_INVITATION'; invitation: LiveInvitation }
  | { type: 'UPDATE_CREATOR_FOLLOW'; creatorId: string; isFollowing: boolean; followerCount: number };

export function liveWorkspaceReducer(state: LiveWorkspaceState, action: LiveStateAction): LiveWorkspaceState {
  switch (action.type) {
    case 'SET_LOADING_OVERVIEW':
      return { ...state, loadingOverview: action.loading };
    case 'SET_ERROR':
      return { ...state, error: action.error };
    case 'SET_OVERVIEW':
      return { ...state, overview: action.overview };
    case 'SET_SESSION':
      return { ...state, currentSession: action.session };
    case 'PATCH_SESSION_STATUS': {
      const updateSession = (s: LiveSession): LiveSession =>
        s.id === action.liveId
          ? {
              ...s,
              status: action.status,
              startedAt: action.startedAt !== undefined ? action.startedAt : s.startedAt,
              endedAt: action.endedAt !== undefined ? action.endedAt : s.endedAt,
              viewerCount: action.status === 'ENDED' || action.status === 'CANCELLED' ? 0 : s.viewerCount,
            }
          : s;
      return {
        ...state,
        currentSession: state.currentSession ? updateSession(state.currentSession) : null,
        overview: {
          ...state.overview,
          activeLives: state.overview.activeLives.map(updateSession),
          popularLives: state.overview.popularLives.map(updateSession),
          scheduledLives: state.overview.scheduledLives.map(updateSession),
          mySessions: state.overview.mySessions.map(updateSession),
        },
      };
    }
    case 'PATCH_VIEWER_COUNT': {
      const patch = (s: LiveSession): LiveSession =>
        s.id === action.liveId
          ? {
              ...s,
              viewerCount: action.viewerCount,
              peakViewerCount: Math.max(s.peakViewerCount, action.viewerCount),
            }
          : s;
      return {
        ...state,
        currentSession: state.currentSession ? patch(state.currentSession) : null,
        overview: {
          ...state.overview,
          activeLives: state.overview.activeLives.map(patch),
          popularLives: state.overview.popularLives.map(patch),
        },
      };
    }
    case 'PATCH_PARTICIPANTS':
      return {
        ...state,
        currentSession:
          state.currentSession && state.currentSession.id === action.liveId
            ? { ...state.currentSession, participants: action.participants }
            : state.currentSession,
      };
    case 'SET_COMMENTS':
      return { ...state, comments: action.comments };
    case 'UPSERT_COMMENT': {
      const exists = state.comments.some((c) => c.id === action.comment.id);
      const nextComments = exists
        ? state.comments.map((c) => (c.id === action.comment.id ? action.comment : c))
        : [...state.comments, action.comment];
      return { ...state, comments: nextComments };
    }
    case 'REMOVE_COMMENT':
      return {
        ...state,
        comments: state.comments.filter((c) => c.id !== action.commentId),
      };
    case 'PUSH_REACTION': {
      const nextReactions = [...state.recentReactions.slice(-14), action.reactionEvent];
      return {
        ...state,
        recentReactions: nextReactions,
        currentSession:
          state.currentSession && state.currentSession.id === action.liveId
            ? { ...state.currentSession, reactionCounts: action.counts }
            : state.currentSession,
      };
    }
    case 'ADD_INVITATION': {
      const exists = state.overview.myInvitations.some((i) => i.id === action.invitation.id);
      if (exists) return state;
      return {
        ...state,
        overview: {
          ...state.overview,
          myInvitations: [action.invitation, ...state.overview.myInvitations],
        },
      };
    }
    case 'UPDATE_CREATOR_FOLLOW': {
      const patchCreator = (c: DiscoverCreator): DiscoverCreator =>
        c.id === action.creatorId
          ? { ...c, isFollowing: action.isFollowing, followerCount: action.followerCount }
          : c;
      const patchSessionCreator = (s: LiveSession): LiveSession =>
        s.creatorId === action.creatorId
          ? { ...s, isFollowingCreator: action.isFollowing, creatorFollowerCount: action.followerCount }
          : s;
      return {
        ...state,
        currentSession: state.currentSession ? patchSessionCreator(state.currentSession) : null,
        overview: {
          ...state.overview,
          discoverCreators: state.overview.discoverCreators.map(patchCreator),
          activeLives: state.overview.activeLives.map(patchSessionCreator),
          popularLives: state.overview.popularLives.map(patchSessionCreator),
          scheduledLives: state.overview.scheduledLives.map(patchSessionCreator),
        },
      };
    }
    default:
      return state;
  }
}
