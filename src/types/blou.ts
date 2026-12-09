export type LanguageCode = 'fr' | 'en' | 'es' | 'pt' | 'sw';

export type NavSection = 'chats' | 'circles' | 'live' | 'profile';

export type PrivacyAudience = 'everyone' | 'contacts' | 'nobody';

export type CirclePrivacy = 'private' | 'hidden' | 'discoverable';

export type CircleCategory =
  | 'education'
  | 'technology'
  | 'entrepreneurship'
  | 'culture'
  | 'business'
  | 'wellness'
  | 'community'
  | 'general';

export type CircleTab = 'publications' | 'files' | 'activities' | 'members';

export type CommunityCategory =
  | 'education'
  | 'technology'
  | 'entrepreneurship'
  | 'entertainment'
  | 'business'
  | 'general';

export type LiveStatus = 'PREPARING' | 'SCHEDULED' | 'LIVE' | 'PAUSED' | 'ENDED' | 'CANCELLED';

export type LiveCategory =
  | 'education'
  | 'technology'
  | 'entrepreneurship'
  | 'culture'
  | 'entertainment'
  | 'business'
  | 'wellness'
  | 'gaming'
  | 'news'
  | 'general';

export type LiveVisibility = 'public' | 'private';
export type LiveMode = 'solo' | 'guests';
export type LiveParticipantRole = 'host' | 'cohost' | 'guest';
export type LiveParticipantStatus = 'invited' | 'joined' | 'left' | 'removed';
export type LiveInvitationStatus = 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
export type LiveReactionEmoji = '❤️' | '🔥' | '👏' | '😮' | '😂' | '🙌';

export interface CountryInfo {
  iso: string;
  name: string;
  dialCode: string;
  flag: string;
  timezones?: string[];
}

export interface UserProfile {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  blouId?: string;
  email?: string;
  emailVerified?: boolean;
  phone?: string | null;
  countryCode: string;
  city?: string | null;
  birthDate?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  createdAt: string;
}

export interface UserSettings {
  userId: string;
  theme: 'light' | 'dark';
  language: LanguageCode;
  privacyPhoto: PrivacyAudience;
  privacyOnline: PrivacyAudience;
  privacyLastSeen: PrivacyAudience;
  privacyGroupAdd: PrivacyAudience;
  privacyContactMe: PrivacyAudience;
  privacyPhoneSearch: boolean;
  blouConnectEnabled: boolean;
  manualMediaDownload: boolean;
  imageCompressionQuality: number;
  videoQuality: 'standard' | 'low';
  notifyMessages: boolean;
  notifyVoice: boolean;
  notifyCalls: boolean;
  notifyReactions: boolean;
  notifyCommunities: boolean;
  appLockPinHash?: boolean;
  biometricEnabled: boolean;
}

export interface UserDevice {
  id: string;
  deviceName: string;
  platform: string;
  lastActiveAt: string;
  createdAt: string;
  isCurrent?: boolean;
}

export interface Attachment {
  id: string;
  messageId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storagePath?: string | null;
  durationSec?: number | null;
}

export interface MessageReaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: string;
}

export interface MessageReceipt {
  messageId: string;
  userId: string;
  status: 'sent' | 'delivered' | 'read';
  updatedAt: string;
}

export interface Message {
  id: string;
  clientMessageId?: string | null;
  conversationId: string;
  senderId: string;
  senderName?: string;
  senderUsername?: string;
  senderAvatar?: string | null;
  type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'system';
  content: string;
  replyToId?: string | null;
  replyPreview?: {
    id: string;
    senderName: string;
    content: string;
    type: string;
  } | null;
  forwardedFromId?: string | null;
  isEdited: boolean;
  isDeletedForAll: boolean;
  isPinned: boolean;
  isStarred?: boolean;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  attachments: Attachment[];
  reactions: MessageReaction[];
  receipts: MessageReceipt[];
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMember {
  userId: string;
  role: 'owner' | 'admin' | 'member';
  profile: UserProfile;
  joinedAt: string;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group' | 'channel';
  title?: string | null;
  avatarUrl?: string | null;
  communityId?: string | null;
  channelId?: string | null;
  members: ConversationMember[];
  lastMessage?: Message | null;
  unreadCount: number;
  updatedAt: string;
  createdAt: string;
}

export interface CircleMember {
  userId: string;
  role: 'owner' | 'admin' | 'member';
  profile: UserProfile;
  joinedAt: string;
}

export interface Circle {
  id: string;
  name: string;
  description: string;
  coverUrl?: string | null;
  category: CircleCategory;
  accentColor: string;
  privacy: CirclePrivacy;
  createdBy: string;
  memberCount: number;
  isMember: boolean;
  myRole?: 'owner' | 'admin' | 'member' | null;
  members: CircleMember[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityChannel {
  id: string;
  communityId: string;
  conversationId: string;
  name: string;
  description?: string | null;
  createdAt: string;
}

export interface CommunityMember {
  userId: string;
  role: 'owner' | 'admin' | 'member';
  canPost: boolean;
  canInvite: boolean;
  profile: UserProfile;
  joinedAt: string;
}

export interface Community {
  id: string;
  name: string;
  description: string;
  category: CommunityCategory;
  avatarUrl?: string | null;
  inviteCode: string;
  createdBy: string;
  memberCount: number;
  isMember: boolean;
  myRole?: 'owner' | 'admin' | 'member' | null;
  channels: CommunityChannel[];
  members: CommunityMember[];
  createdAt: string;
}

export interface LiveParticipant {
  id: string;
  liveId: string;
  userId: string;
  role: LiveParticipantRole;
  status: LiveParticipantStatus;
  canPublishAudio: boolean;
  canPublishVideo: boolean;
  isMuted: boolean;
  isCameraOff: boolean;
  joinedAt?: string | null;
  leftAt?: string | null;
  createdAt: string;
  profile: UserProfile;
}

export interface LiveInvitation {
  id: string;
  liveId: string;
  inviterId: string;
  inviteeId: string;
  role: 'cohost' | 'guest';
  status: LiveInvitationStatus;
  canPublishAudio: boolean;
  canPublishVideo: boolean;
  message?: string | null;
  respondedAt?: string | null;
  createdAt: string;
  inviter?: UserProfile | null;
  invitee?: UserProfile | null;
  liveTitle?: string;
  liveCategory?: LiveCategory;
  liveStatus?: LiveStatus;
  liveCoverUrl?: string | null;
}

export interface LiveUserBadge {
  level: number;
  points: number;
  tier: 'starter' | 'rising' | 'creator' | 'elite';
  isVerifiedCreator: boolean;
}

export interface LiveStory {
  id: string;
  userId: string;
  mediaUrl?: string | null;
  mediaType: 'image' | 'video' | 'text';
  caption: string;
  bgStyle: 'noir' | 'slate' | 'light';
  likesCount: number;
  viewCount: number;
  isViewed: boolean;
  isLiked: boolean;
  activeLiveId?: string | null;
  expiresAt: string;
  createdAt: string;
  author?: UserProfile | null;
  authorBadge?: LiveUserBadge | null;
}

export interface LiveComment {
  id: string;
  liveId: string;
  userId: string;
  content: string;
  isPinned: boolean;
  isDeleted: boolean;
  createdAt: string;
  author?: UserProfile | null;
  authorBadge?: LiveUserBadge | null;
}

export interface LiveScheduleInfo {
  id: string;
  scheduledAt: string;
  timezone: string;
  reminderCount: number;
  status: 'upcoming' | 'started' | 'cancelled';
  hasReminder: boolean;
}

export interface LiveSession {
  id: string;
  creatorId: string;
  creator?: UserProfile | null;
  creatorBadge?: LiveUserBadge | null;
  creatorFollowerCount: number;
  isFollowingCreator: boolean;
  title: string;
  description: string;
  category: LiveCategory;
  coverUrl?: string | null;
  visibility: LiveVisibility;
  mode: LiveMode;
  status: LiveStatus;
  viewerCount: number;
  peakViewerCount: number;
  cheerTotal?: number;
  commentCount?: number;
  activeViewers?: UserProfile[];
  providerName: string;
  providerRoomName?: string | null;
  micEnabled: boolean;
  cameraEnabled: boolean;
  scheduledFor?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  schedule?: LiveScheduleInfo | null;
  participants: LiveParticipant[];
  invitations: LiveInvitation[];
  reactionCounts: Record<string, number>;
}

export interface DiscoverCreator extends UserProfile {
  followerCount: number;
  liveCount: number;
  activeLiveId?: string | null;
  isFollowing: boolean;
  badge?: LiveUserBadge | null;
}

export interface LiveOverviewPayload {
  activeLives: LiveSession[];
  popularLives: LiveSession[];
  scheduledLives: LiveSession[];
  discoverCreators: DiscoverCreator[];
  mySessions: LiveSession[];
  myInvitations: LiveInvitation[];
  stories?: LiveStory[];
  myBadge?: LiveUserBadge | null;
}

export interface CallRecord {
  id: string;
  conversationId: string;
  initiatorId: string;
  callType: 'audio' | 'video';
  isGroup: boolean;
  status: 'ringing' | 'active' | 'ended' | 'declined' | 'missed';
  startedAt: string;
  endedAt?: string | null;
  durationSec?: number | null;
  participants: Array<{
    userId: string;
    firstName: string;
    lastName: string;
    username: string;
    avatarUrl?: string | null;
    status: string;
  }>;
}

export type ConnectionRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface ConnectionRelationInfo {
  id: string | null;
  status: 'none' | ConnectionRequestStatus;
  direction: 'incoming' | 'outgoing' | null;
  createdAt: string | null;
  respondedAt: string | null;
}

export interface PublicUserSearchItem extends UserProfile {
  isContact?: boolean;
  isMutualContact?: boolean;
  canMessage?: boolean;
  messageRestrictionReason?: string | null;
  connection?: ConnectionRelationInfo;
}

export interface ConnectionRequestItem {
  id: string;
  senderId: string;
  recipientId: string;
  status: ConnectionRequestStatus;
  respondedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  sender?: UserProfile | null;
  recipient?: UserProfile | null;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type:
    | 'message'
    | 'voice'
    | 'incoming_call'
    | 'missed_call'
    | 'reaction'
    | 'community_invite'
    | 'community_member'
    | 'circle_invite'
    | 'circle_member'
    | 'live_invite'
    | 'live_started'
    | 'live_scheduled'
    | 'connection_request'
    | 'connection_accepted';
  title: string;
  body: string;
  referenceId?: string | null;
  isRead: boolean;
  createdAt: string;
}

