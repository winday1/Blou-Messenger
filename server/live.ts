import crypto from 'node:crypto';
import type { Express } from 'express';
import { type AuthRequest, requireAuth } from './auth.ts';
import { db } from './db.ts';
import { formatProfile, isBlockedBetween } from './helpers.ts';
import { hasStoredFileBackup, resolveSafeUploadPath } from './uploads.ts';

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

const ALLOWED_LIVE_CATEGORIES = new Set<LiveCategory>([
  'education',
  'technology',
  'entrepreneurship',
  'culture',
  'entertainment',
  'business',
  'wellness',
  'gaming',
  'news',
  'general',
]);

const ALLOWED_LIVE_REACTIONS = new Set(['❤️', '🔥', '👏', '😮', '😂', '🙌']);

const VALID_TRANSITIONS: Record<LiveStatus, Set<LiveStatus>> = {
  PREPARING: new Set(['LIVE', 'SCHEDULED', 'CANCELLED']),
  SCHEDULED: new Set(['LIVE', 'PREPARING', 'CANCELLED']),
  LIVE: new Set(['PAUSED', 'ENDED']),
  PAUSED: new Set(['LIVE', 'ENDED']),
  ENDED: new Set([]),
  CANCELLED: new Set([]),
};

export interface LiveRouteDeps {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
  broadcastToLive: (liveId: string, event: string, payload: unknown, excludeUserId?: string) => void;
  createNotification: (userId: string, type: string, title: string, body: string, referenceId?: string) => void;
}

function getActiveViewerCount(liveId: string): number {
  const cutoff = new Date(Date.now() - 90_000).toISOString();
  db.prepare(
    `UPDATE live_viewers
     SET is_active = 0, left_at = COALESCE(left_at, ?)
     WHERE live_id = ? AND is_active = 1 AND last_heartbeat_at < ?`
  ).run(new Date().toISOString(), liveId, cutoff);

  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_viewers WHERE live_id = ? AND is_active = 1')
    .get(liveId) as { cnt: number };
  return Number(row?.cnt || 0);
}

function syncViewerCount(liveId: string): number {
  const activeCount = getActiveViewerCount(liveId);
  const current = db.prepare('SELECT peak_viewer_count FROM live_sessions WHERE id = ?').get(liveId) as
    | { peak_viewer_count: number }
    | undefined;
  const peak = Math.max(Number(current?.peak_viewer_count || 0), activeCount);
  db.prepare('UPDATE live_sessions SET viewer_count = ?, peak_viewer_count = ? WHERE id = ?').run(
    activeCount,
    peak,
    liveId
  );
  return activeCount;
}

function getParticipantRow(liveId: string, userId: string) {
  return db
    .prepare('SELECT * FROM live_participants WHERE live_id = ? AND user_id = ?')
    .get(liveId, userId) as Record<string, any> | undefined;
}

function isLiveHost(liveRow: Record<string, any>, userId: string): boolean {
  if (liveRow.creator_id === userId) return true;
  const part = getParticipantRow(liveRow.id, userId);
  return Boolean(part && (part.role === 'host' || part.role === 'cohost') && part.status === 'joined');
}

function canUserAccessLive(liveRow: Record<string, any>, userId: string): boolean {
  if (liveRow.visibility === 'public' || liveRow.creator_id === userId) return true;
  const part = db
    .prepare("SELECT 1 FROM live_participants WHERE live_id = ? AND user_id = ? AND status IN ('invited', 'joined')")
    .get(liveRow.id, userId);
  if (part) return true;
  const inv = db
    .prepare("SELECT 1 FROM live_invitations WHERE live_id = ? AND invitee_id = ? AND status IN ('pending', 'accepted')")
    .get(liveRow.id, userId);
  return Boolean(inv);
}

function hydrateParticipant(row: Record<string, any>, viewerId: string) {
  return {
    id: row.id,
    liveId: row.live_id,
    userId: row.user_id,
    role: row.role as 'host' | 'cohost' | 'guest',
    status: row.status as 'invited' | 'joined' | 'left' | 'removed',
    canPublishAudio: Boolean(row.can_publish_audio),
    canPublishVideo: Boolean(row.can_publish_video),
    isMuted: Boolean(row.is_muted),
    isCameraOff: Boolean(row.is_camera_off),
    joinedAt: row.joined_at || null,
    leftAt: row.left_at || null,
    createdAt: row.created_at,
    profile: formatProfile(row, viewerId),
  };
}

function resolveLiveAssetUrl(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;
  if (str.startsWith('/uploads/')) {
    return resolveSafeUploadPath(str) || hasStoredFileBackup(str) ? str : null;
  }
  return str;
}

export function computeUserBadge(userId: string) {
  const followRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
    .get(userId) as { cnt: number };
  const liveRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_sessions WHERE creator_id = ?')
    .get(userId) as { cnt: number };
  const storyRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_stories WHERE user_id = ?')
    .get(userId) as { cnt: number };
  const commentRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_comments WHERE user_id = ? AND is_deleted = 0')
    .get(userId) as { cnt: number };
  const reactionRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_reactions WHERE user_id = ?')
    .get(userId) as { cnt: number };
  const cheersReceivedRow = db
    .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM live_cheers WHERE recipient_id = ?')
    .get(userId) as { total: number };
  const cheersSentRow = db
    .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM live_cheers WHERE sender_id = ?')
    .get(userId) as { total: number };

  const followerCount = Number(followRow?.cnt || 0);
  const liveCount = Number(liveRow?.cnt || 0);
  const storyCount = Number(storyRow?.cnt || 0);
  const commentCount = Number(commentRow?.cnt || 0);
  const reactionCount = Number(reactionRow?.cnt || 0);
  const cheersReceived = Number(cheersReceivedRow?.total || 0);
  const cheersSent = Number(cheersSentRow?.total || 0);

  const points =
    followerCount * 20 +
    liveCount * 50 +
    storyCount * 15 +
    commentCount * 5 +
    reactionCount * 2 +
    cheersReceived +
    Math.floor(cheersSent * 0.5);

  const level = Math.max(1, Math.floor(points / 100) + 1);
  const tier: 'starter' | 'rising' | 'creator' | 'elite' =
    points >= 1000 ? 'elite' : points >= 300 ? 'creator' : points >= 100 ? 'rising' : 'starter';

  return {
    level,
    points,
    tier,
    isVerifiedCreator: liveCount >= 1 || followerCount >= 5 || points >= 200,
  };
}

function hydrateLiveStory(row: Record<string, any>, viewerId: string) {
  const author = db.prepare('SELECT * FROM profiles WHERE id = ?').get(row.user_id) as Record<string, any> | undefined;
  const activeLiveRow = db
    .prepare(
      `SELECT id FROM live_sessions
       WHERE creator_id = ? AND status = 'LIVE' AND visibility = 'public'
       ORDER BY started_at DESC LIMIT 1`
    )
    .get(row.user_id) as { id: string } | undefined;

  const viewCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_story_views WHERE story_id = ?')
    .get(row.id) as { cnt: number };
  const isViewed = Boolean(
    db.prepare('SELECT 1 FROM live_story_views WHERE story_id = ? AND user_id = ?').get(row.id, viewerId)
  );
  const isLiked = Boolean(
    db.prepare('SELECT 1 FROM live_story_likes WHERE story_id = ? AND user_id = ?').get(row.id, viewerId)
  );

  return {
    id: row.id,
    userId: row.user_id,
    mediaUrl: resolveLiveAssetUrl(row.media_url),
    mediaType: (row.media_type || 'image') as 'image' | 'video' | 'text',
    caption: row.caption || '',
    bgStyle: row.bg_style || 'noir',
    likesCount: Number(row.likes_count || 0),
    viewCount: Number(viewCountRow?.cnt || 0),
    isViewed,
    isLiked,
    activeLiveId: activeLiveRow?.id || null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    author: author ? formatProfile(author, viewerId) : null,
    authorBadge: computeUserBadge(row.user_id),
  };
}

function hydrateInvitation(row: Record<string, any>, viewerId: string) {
  const inviter = db.prepare('SELECT * FROM profiles WHERE id = ?').get(row.inviter_id) as Record<string, any> | undefined;
  const invitee = db.prepare('SELECT * FROM profiles WHERE id = ?').get(row.invitee_id) as Record<string, any> | undefined;
  const live = db.prepare('SELECT id, title, category, status, cover_url, mode FROM live_sessions WHERE id = ?').get(row.live_id) as
    | Record<string, any>
    | undefined;

  return {
    id: row.id,
    liveId: row.live_id,
    inviterId: row.inviter_id,
    inviteeId: row.invitee_id,
    role: row.role as 'cohost' | 'guest',
    status: row.status as 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired',
    canPublishAudio: Boolean(row.can_publish_audio),
    canPublishVideo: Boolean(row.can_publish_video),
    message: row.message || null,
    respondedAt: row.responded_at || null,
    createdAt: row.created_at,
    inviter: inviter ? formatProfile(inviter, viewerId) : null,
    invitee: invitee ? formatProfile(invitee, viewerId) : null,
    liveTitle: live?.title || '',
    liveCategory: live?.category || 'general',
    liveStatus: live?.status || 'PREPARING',
    liveCoverUrl: resolveLiveAssetUrl(live?.cover_url),
  };
}

function hydrateComment(row: Record<string, any>, viewerId: string) {
  const author = db.prepare('SELECT * FROM profiles WHERE id = ?').get(row.user_id) as Record<string, any> | undefined;
  return {
    id: row.id,
    liveId: row.live_id,
    userId: row.user_id,
    content: row.is_deleted ? '' : row.content,
    isPinned: Boolean(row.is_pinned),
    isDeleted: Boolean(row.is_deleted),
    createdAt: row.created_at,
    author: author ? formatProfile(author, viewerId) : null,
    authorBadge: computeUserBadge(row.user_id),
  };
}

export function hydrateLiveSession(liveRow: Record<string, any>, viewerId: string) {
  const creatorRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(liveRow.creator_id) as
    | Record<string, any>
    | undefined;

  const participantRows = db
    .prepare(
      `SELECT lp.id, lp.live_id, lp.user_id, lp.role, lp.status,
              lp.can_publish_audio, lp.can_publish_video, lp.is_muted, lp.is_camera_off,
              lp.joined_at, lp.left_at, lp.created_at, p.*
       FROM live_participants lp
       JOIN profiles p ON p.id = lp.user_id
       WHERE lp.live_id = ?
       ORDER BY CASE lp.role WHEN 'host' THEN 0 WHEN 'cohost' THEN 1 ELSE 2 END, lp.created_at ASC`
    )
    .all(liveRow.id) as Array<Record<string, any>>;

  const followerRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
    .get(liveRow.creator_id) as { cnt: number };

  const isFollowingCreator =
    liveRow.creator_id !== viewerId &&
    Boolean(
      db
        .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
        .get(viewerId, liveRow.creator_id)
    );

  const scheduleRow = db
    .prepare('SELECT * FROM live_schedules WHERE live_id = ?')
    .get(liveRow.id) as Record<string, any> | undefined;

  const hasReminder = Boolean(
    scheduleRow &&
      db
        .prepare('SELECT 1 FROM live_schedule_reminders WHERE schedule_id = ? AND user_id = ?')
        .get(scheduleRow.id, viewerId)
  );

  const viewerCount =
    liveRow.status === 'LIVE' || liveRow.status === 'PAUSED' ? syncViewerCount(liveRow.id) : Number(liveRow.viewer_count || 0);

  const hostOrCohost = isLiveHost(liveRow, viewerId);
  const invitationRows = hostOrCohost
    ? (db
        .prepare(
          `SELECT * FROM live_invitations
           WHERE live_id = ? AND status IN ('pending', 'accepted', 'declined')
           ORDER BY created_at DESC LIMIT 40`
        )
        .all(liveRow.id) as Array<Record<string, any>>)
    : (db
        .prepare(
          `SELECT * FROM live_invitations
           WHERE live_id = ? AND invitee_id = ? AND status = 'pending'
           ORDER BY created_at DESC LIMIT 5`
        )
        .all(liveRow.id, viewerId) as Array<Record<string, any>>);

  const reactionSummaryRows = db
    .prepare(
      `SELECT reaction, COUNT(*) AS cnt
       FROM live_reactions
       WHERE live_id = ?
       GROUP BY reaction`
    )
    .all(liveRow.id) as Array<{ reaction: string; cnt: number }>;

  const reactionCounts: Record<string, number> = {};
  for (const r of reactionSummaryRows) {
    reactionCounts[r.reaction] = Number(r.cnt || 0);
  }

  const cheerRow = db
    .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM live_cheers WHERE live_id = ?')
    .get(liveRow.id) as { total: number };

  const commentCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM live_comments WHERE live_id = ? AND is_deleted = 0')
    .get(liveRow.id) as { cnt: number };

  const activeViewerRows = db
    .prepare(
      `SELECT p.* FROM live_viewers lv
       JOIN profiles p ON p.id = lv.user_id
       WHERE lv.live_id = ? AND lv.is_active = 1
       ORDER BY lv.last_heartbeat_at DESC
       LIMIT 6`
    )
    .all(liveRow.id) as Array<Record<string, any>>;

  return {
    id: liveRow.id,
    creatorId: liveRow.creator_id,
    creator: creatorRow ? formatProfile(creatorRow, viewerId) : null,
    creatorBadge: computeUserBadge(liveRow.creator_id),
    creatorFollowerCount: Number(followerRow?.cnt || 0),
    isFollowingCreator,
    title: liveRow.title,
    description: liveRow.description || '',
    category: liveRow.category as LiveCategory,
    coverUrl: resolveLiveAssetUrl(liveRow.cover_url),
    visibility: liveRow.visibility as 'public' | 'private',
    mode: liveRow.mode as 'solo' | 'guests',
    status: liveRow.status as LiveStatus,
    viewerCount,
    peakViewerCount: Number(liveRow.peak_viewer_count || 0),
    cheerTotal: Number(cheerRow?.total || 0),
    commentCount: Number(commentCountRow?.cnt || 0),
    activeViewers: activeViewerRows.map((v) => formatProfile(v, viewerId)),
    providerName: liveRow.provider_name || 'unconfigured',
    providerRoomName: liveRow.provider_room_name || null,
    micEnabled: Boolean(liveRow.mic_enabled),
    cameraEnabled: Boolean(liveRow.camera_enabled),
    scheduledFor: liveRow.scheduled_for || null,
    startedAt: liveRow.started_at || null,
    endedAt: liveRow.ended_at || null,
    createdAt: liveRow.created_at,
    updatedAt: liveRow.updated_at,
    schedule: scheduleRow
      ? {
          id: scheduleRow.id,
          scheduledAt: scheduleRow.scheduled_at,
          timezone: scheduleRow.timezone,
          reminderCount: Number(scheduleRow.reminder_count || 0),
          status: scheduleRow.status,
          hasReminder,
        }
      : null,
    participants: participantRows.map((p) => hydrateParticipant(p, viewerId)),
    invitations: invitationRows.map((i) => hydrateInvitation(i, viewerId)),
    reactionCounts,
  };
}

export function registerLiveRoutes(app: Express, deps: LiveRouteDeps) {
  // 1. Overview (En direct maintenant · Créateurs à découvrir · Lives populaires · Prochains directs · Mes invitations)
  app.get('/api/live/overview', requireAuth, (req: AuthRequest, res) => {
    const viewerId = req.userId!;
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();

    const allAccessible = db
      .prepare(
        `SELECT ls.* FROM live_sessions ls
         WHERE (
           ls.visibility = 'public'
           OR ls.creator_id = ?
           OR EXISTS (SELECT 1 FROM live_participants lp WHERE lp.live_id = ls.id AND lp.user_id = ? AND lp.status IN ('invited', 'joined'))
           OR EXISTS (SELECT 1 FROM live_invitations li WHERE li.live_id = ls.id AND li.invitee_id = ? AND li.status IN ('pending', 'accepted'))
         )
         ORDER BY ls.updated_at DESC, ls.created_at DESC
         LIMIT 120`
      )
      .all(viewerId, viewerId, viewerId) as Array<Record<string, any>>;

    const matchesFilter = (row: Record<string, any>) => {
      if (isBlockedBetween(viewerId, row.creator_id)) return false;
      if (category && category !== 'all' && row.category !== category) return false;
      if (!q) return true;
      const creator = db.prepare('SELECT first_name, last_name, username FROM profiles WHERE id = ?').get(row.creator_id) as
        | { first_name: string; last_name: string; username: string }
        | undefined;
      const creatorText = creator ? `${creator.first_name} ${creator.last_name} ${creator.username}`.toLowerCase() : '';
      return (
        String(row.title || '').toLowerCase().includes(q) ||
        String(row.description || '').toLowerCase().includes(q) ||
        String(row.category || '').toLowerCase().includes(q) ||
        creatorText.includes(q)
      );
    };

    const filtered = allAccessible.filter(matchesFilter);

    const activeLives = filtered
      .filter((r) => r.status === 'LIVE' || r.status === 'PAUSED')
      .map((r) => hydrateLiveSession(r, viewerId))
      .sort((a, b) => {
        if (a.status === 'LIVE' && b.status !== 'LIVE') return -1;
        if (a.status !== 'LIVE' && b.status === 'LIVE') return 1;
        return b.viewerCount - a.viewerCount;
      });

    const popularLives = filtered
      .filter((r) => r.status === 'LIVE' || r.status === 'PAUSED' || r.status === 'ENDED')
      .map((r) => hydrateLiveSession(r, viewerId))
      .sort((a, b) => {
        const aScore = a.status === 'LIVE' ? a.viewerCount * 1000 + a.peakViewerCount : a.peakViewerCount;
        const bScore = b.status === 'LIVE' ? b.viewerCount * 1000 + b.peakViewerCount : b.peakViewerCount;
        return bScore - aScore;
      })
      .slice(0, 12);

    const scheduledLives = filtered
      .filter((r) => r.status === 'SCHEDULED')
      .map((r) => hydrateLiveSession(r, viewerId))
      .sort((a, b) => {
        const at = a.scheduledFor ? new Date(a.scheduledFor).getTime() : Number.MAX_SAFE_INTEGER;
        const bt = b.scheduledFor ? new Date(b.scheduledFor).getTime() : Number.MAX_SAFE_INTEGER;
        return at - bt;
      });

    const mySessions = filtered
      .filter((r) => r.creator_id === viewerId)
      .map((r) => hydrateLiveSession(r, viewerId));

    const myInvitationRows = db
      .prepare(
        `SELECT li.* FROM live_invitations li
         JOIN live_sessions ls ON ls.id = li.live_id
         WHERE li.invitee_id = ? AND li.status = 'pending'
           AND ls.status IN ('PREPARING', 'SCHEDULED', 'LIVE', 'PAUSED')
         ORDER BY li.created_at DESC
         LIMIT 25`
      )
      .all(viewerId) as Array<Record<string, any>>;

    const creatorRows = db
      .prepare(
        `SELECT p.*,
                (SELECT COUNT(*) FROM user_follows uf WHERE uf.following_id = p.id) AS follower_count,
                (SELECT COUNT(*) FROM live_sessions ls WHERE ls.creator_id = p.id AND ls.visibility = 'public') AS live_total,
                (SELECT ls2.id FROM live_sessions ls2 WHERE ls2.creator_id = p.id AND ls2.status = 'LIVE' AND ls2.visibility = 'public' ORDER BY ls2.started_at DESC LIMIT 1) AS active_live_id
         FROM profiles p
         JOIN users u ON u.id = p.id
         WHERE u.email_verified = 1
           AND p.id != ?
           AND NOT EXISTS (
             SELECT 1 FROM blocked_users b
             WHERE (b.blocker_id = ? AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?)
           )
         ORDER BY (active_live_id IS NOT NULL) DESC, follower_count DESC, live_total DESC, p.created_at DESC
         LIMIT 40`
      )
      .all(viewerId, viewerId, viewerId) as Array<Record<string, any>>;

    const discoverCreators = creatorRows
      .filter((c) => {
        if (!q) return true;
        const full = `${c.first_name} ${c.last_name} ${c.username} ${c.bio || ''}`.toLowerCase();
        return full.includes(q);
      })
      .slice(0, 18)
      .map((c) => ({
        ...formatProfile(c, viewerId),
        followerCount: Number(c.follower_count || 0),
        liveCount: Number(c.live_total || 0),
        activeLiveId: c.active_live_id || null,
        isFollowing: Boolean(
          db.prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?').get(viewerId, c.id)
        ),
        badge: computeUserBadge(c.id),
      }));

    const nowIso = new Date().toISOString();
    const storyRows = db
      .prepare(
        `SELECT ls.* FROM live_stories ls
         JOIN profiles p ON p.id = ls.user_id
         WHERE ls.expires_at > ?
           AND NOT EXISTS (
             SELECT 1 FROM blocked_users b
             WHERE (b.blocker_id = ? AND b.blocked_id = ls.user_id) OR (b.blocker_id = ls.user_id AND b.blocked_id = ?)
           )
         ORDER BY (ls.user_id = ?) DESC, ls.created_at DESC
         LIMIT 60`
      )
      .all(nowIso, viewerId, viewerId, viewerId) as Array<Record<string, any>>;

    const stories = storyRows
      .filter((s) => {
        if (!q) return true;
        const author = db.prepare('SELECT first_name, last_name, username FROM profiles WHERE id = ?').get(s.user_id) as
          | { first_name: string; last_name: string; username: string }
          | undefined;
        const text = `${s.caption || ''} ${author?.first_name || ''} ${author?.last_name || ''} ${author?.username || ''}`.toLowerCase();
        return text.includes(q);
      })
      .map((s) => hydrateLiveStory(s, viewerId));

    res.json({
      activeLives,
      popularLives,
      scheduledLives,
      discoverCreators,
      mySessions,
      myInvitations: myInvitationRows.map((i) => hydrateInvitation(i, viewerId)),
      stories,
      myBadge: computeUserBadge(viewerId),
    });
  });

  // 2. Create a LIVE session (PREPARING or SCHEDULED)
  app.post('/api/live/sessions', requireAuth, (req: AuthRequest, res) => {
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = String(req.body?.category || 'general').trim() as LiveCategory;
    const visibility = req.body?.visibility === 'private' ? 'private' : 'public';
    const mode = req.body?.mode === 'guests' ? 'guests' : 'solo';
    const coverUrl = req.body?.coverUrl ? String(req.body.coverUrl).trim() : null;
    const micEnabled = req.body?.micEnabled !== undefined ? Boolean(req.body.micEnabled) : true;
    const cameraEnabled = req.body?.cameraEnabled !== undefined ? Boolean(req.body.cameraEnabled) : true;
    const scheduledFor = req.body?.scheduledFor ? String(req.body.scheduledFor).trim() : null;
    const timezone = String(req.body?.timezone || 'UTC').trim().slice(0, 64) || 'UTC';
    const startImmediately = Boolean(req.body?.startImmediately);

    if (title.length < 3 || title.length > 100) {
      return res.status(400).json({ error: 'Le titre du LIVE doit contenir entre 3 et 100 caractères.' });
    }
    if (description.length > 600) {
      return res.status(400).json({ error: 'La description ne peut pas dépasser 600 caractères.' });
    }
    if (!ALLOWED_LIVE_CATEGORIES.has(category)) {
      return res.status(400).json({ error: 'Catégorie de LIVE invalide.' });
    }
    if (coverUrl && !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(coverUrl)) {
      return res.status(400).json({ error: 'Image de couverture invalide.' });
    }
    if (scheduledFor) {
      const ts = new Date(scheduledFor).getTime();
      if (Number.isNaN(ts)) {
        return res.status(400).json({ error: 'Date de programmation invalide.' });
      }
    }

    const liveId = crypto.randomUUID();
    const now = new Date().toISOString();
    const status: LiveStatus = scheduledFor && !startImmediately ? 'SCHEDULED' : startImmediately ? 'LIVE' : 'PREPARING';
    const startedAt = status === 'LIVE' ? now : null;
    const providerRoomName = `blou-live-${liveId}`;

    db.exec('BEGIN');
    try {
      db.prepare(
        `INSERT INTO live_sessions (
          id, creator_id, title, description, category, cover_url, visibility, mode, status,
          viewer_count, peak_viewer_count, provider_name, provider_room_name,
          mic_enabled, camera_enabled, scheduled_for, started_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'unconfigured', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        liveId,
        req.userId!,
        title,
        description,
        category,
        coverUrl,
        visibility,
        mode,
        status,
        providerRoomName,
        micEnabled ? 1 : 0,
        cameraEnabled ? 1 : 0,
        scheduledFor,
        startedAt,
        now,
        now
      );

      db.prepare(
        `INSERT INTO live_participants (
          id, live_id, user_id, role, status, can_publish_audio, can_publish_video,
          is_muted, is_camera_off, joined_at, created_at
        ) VALUES (?, ?, ?, 'host', 'joined', 1, 1, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        liveId,
        req.userId!,
        micEnabled ? 0 : 1,
        cameraEnabled ? 0 : 1,
        now,
        now
      );

      if (scheduledFor) {
        db.prepare(
          `INSERT INTO live_schedules (id, live_id, creator_id, scheduled_at, timezone, reminder_count, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
        ).run(
          crypto.randomUUID(),
          liveId,
          req.userId!,
          new Date(scheduledFor).toISOString(),
          timezone,
          status === 'LIVE' ? 'started' : 'upcoming',
          now,
          now
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const row = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveId) as Record<string, any>;
    const hydrated = hydrateLiveSession(row, req.userId!);
    res.status(201).json({ live: hydrated });
  });

  // 3. Get single LIVE session
  app.get('/api/live/sessions/:id', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Ce LIVE est privé.' });
    }
    res.json({ live: hydrateLiveSession(liveRow, req.userId!) });
  });

  // 4. Update LIVE session settings (host only)
  app.patch('/api/live/sessions/:id', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (liveRow.creator_id !== req.userId) {
      return res.status(403).json({ error: 'Seul le créateur peut modifier ce LIVE.' });
    }
    if (liveRow.status === 'ENDED' || liveRow.status === 'CANCELLED') {
      return res.status(400).json({ error: 'Un LIVE terminé ou annulé ne peut plus être modifié.' });
    }

    const nextTitle = req.body?.title !== undefined ? String(req.body.title).trim() : liveRow.title;
    const nextDescription =
      req.body?.description !== undefined ? String(req.body.description).trim() : liveRow.description;
    const nextCategory =
      req.body?.category !== undefined ? String(req.body.category).trim() : liveRow.category;
    const nextVisibility =
      req.body?.visibility !== undefined
        ? req.body.visibility === 'private'
          ? 'private'
          : 'public'
        : liveRow.visibility;
    const nextMode =
      req.body?.mode !== undefined ? (req.body.mode === 'guests' ? 'guests' : 'solo') : liveRow.mode;
    const nextMic =
      req.body?.micEnabled !== undefined ? (req.body.micEnabled ? 1 : 0) : liveRow.mic_enabled;
    const nextCam =
      req.body?.cameraEnabled !== undefined ? (req.body.cameraEnabled ? 1 : 0) : liveRow.camera_enabled;
    const nextCover =
      req.body?.coverUrl !== undefined
        ? req.body.coverUrl
          ? String(req.body.coverUrl).trim()
          : null
        : liveRow.cover_url;

    if (nextTitle.length < 3 || nextTitle.length > 100) {
      return res.status(400).json({ error: 'Le titre du LIVE doit contenir entre 3 et 100 caractères.' });
    }
    if (!ALLOWED_LIVE_CATEGORIES.has(nextCategory as LiveCategory)) {
      return res.status(400).json({ error: 'Catégorie invalide.' });
    }
    if (nextCover && !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(nextCover)) {
      return res.status(400).json({ error: 'Image de couverture invalide.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE live_sessions SET
        title = ?, description = ?, category = ?, visibility = ?, mode = ?,
        mic_enabled = ?, camera_enabled = ?, cover_url = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextTitle, nextDescription, nextCategory, nextVisibility, nextMode, nextMic, nextCam, nextCover, now, liveRow.id);

    db.prepare('UPDATE live_participants SET is_muted = ?, is_camera_off = ? WHERE live_id = ? AND user_id = ?').run(
      nextMic ? 0 : 1,
      nextCam ? 0 : 1,
      liveRow.id,
      req.userId!
    );

    const updated = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveRow.id) as Record<string, any>;
    const hydrated = hydrateLiveSession(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:updated', hydrated);
    res.json({ live: hydrated });
  });

  // 5. Transition LIVE status (PREPARING | SCHEDULED | LIVE | PAUSED | ENDED | CANCELLED)
  app.post('/api/live/sessions/:id/status', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (liveRow.creator_id !== req.userId) {
      return res.status(403).json({ error: 'Seul le créateur peut changer le statut du LIVE.' });
    }

    const nextStatus = String(req.body?.status || '').toUpperCase() as LiveStatus;
    const currentStatus = liveRow.status as LiveStatus;
    if (nextStatus === currentStatus) {
      return res.json({ live: hydrateLiveSession(liveRow, req.userId!) });
    }
    if (!VALID_TRANSITIONS[currentStatus]?.has(nextStatus)) {
      return res.status(400).json({ error: `Transition invalide : ${currentStatus} → ${nextStatus}.` });
    }

    const now = new Date().toISOString();
    const startedAt = nextStatus === 'LIVE' && !liveRow.started_at ? now : liveRow.started_at;
    const endedAt = nextStatus === 'ENDED' || nextStatus === 'CANCELLED' ? now : liveRow.ended_at;

    db.prepare(
      'UPDATE live_sessions SET status = ?, started_at = ?, ended_at = ?, updated_at = ? WHERE id = ?'
    ).run(nextStatus, startedAt, endedAt, now, liveRow.id);

    if (nextStatus === 'LIVE') {
      db.prepare("UPDATE live_schedules SET status = 'started', updated_at = ? WHERE live_id = ?").run(now, liveRow.id);
      if (liveRow.visibility === 'public') {
        const creator = db.prepare('SELECT first_name, last_name FROM profiles WHERE id = ?').get(req.userId!) as {
          first_name: string;
          last_name: string;
        };
        const followers = db
          .prepare('SELECT follower_id FROM user_follows WHERE following_id = ?')
          .all(req.userId!) as Array<{ follower_id: string }>;
        for (const f of followers) {
          deps.createNotification(
            f.follower_id,
            'live_started',
            `${creator.first_name} ${creator.last_name} est en LIVE`,
            liveRow.title,
            liveRow.id
          );
        }
      }
    } else if (nextStatus === 'ENDED' || nextStatus === 'CANCELLED') {
      db.prepare("UPDATE live_viewers SET is_active = 0, left_at = COALESCE(left_at, ?) WHERE live_id = ?").run(
        now,
        liveRow.id
      );
      db.prepare('UPDATE live_sessions SET viewer_count = 0 WHERE id = ?').run(liveRow.id);
      if (nextStatus === 'CANCELLED') {
        db.prepare("UPDATE live_schedules SET status = 'cancelled', updated_at = ? WHERE live_id = ?").run(now, liveRow.id);
      }
    }

    const updated = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveRow.id) as Record<string, any>;
    const hydrated = hydrateLiveSession(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:status', {
      liveId: liveRow.id,
      status: nextStatus,
      startedAt: hydrated.startedAt,
      endedAt: hydrated.endedAt,
    });
    res.json({ live: hydrated });
  });

  // 6. Server-side video token preparation endpoint (Stage 2 provider ready — no provider secrets on client)
  app.post('/api/live/sessions/:id/token', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé à ce LIVE.' });
    }
    if (liveRow.status === 'ENDED' || liveRow.status === 'CANCELLED') {
      return res.status(400).json({ error: 'Ce LIVE est terminé ou annulé.' });
    }

    const participant = getParticipantRow(liveRow.id, req.userId!);
    const role: 'host' | 'cohost' | 'guest' | 'viewer' =
      liveRow.creator_id === req.userId
        ? 'host'
        : participant && participant.status === 'joined'
        ? (participant.role as 'host' | 'cohost' | 'guest')
        : 'viewer';

    const permissions = {
      canPublishAudio: role !== 'viewer' && (role === 'host' || Boolean(participant?.can_publish_audio)),
      canPublishVideo: role !== 'viewer' && (role === 'host' || Boolean(participant?.can_publish_video)),
      canSubscribe: true,
    };

    res.json({
      providerConfigured: false,
      provider: liveRow.provider_name || 'unconfigured',
      stage: 2,
      token: null,
      roomName: liveRow.provider_room_name || `blou-live-${liveRow.id}`,
      participantIdentity: req.userId!,
      role,
      permissions,
    });
  });

  // 7. Real viewer tracking (join, heartbeat, leave)
  app.post('/api/live/sessions/:id/viewers/join', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Ce LIVE est privé.' });
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO live_viewers (live_id, user_id, joined_at, last_heartbeat_at, left_at, is_active)
       VALUES (?, ?, ?, ?, NULL, 1)
       ON CONFLICT(live_id, user_id) DO UPDATE SET
         last_heartbeat_at = excluded.last_heartbeat_at,
         left_at = NULL,
         is_active = 1`
    ).run(liveRow.id, req.userId!, now, now);

    const viewerCount = syncViewerCount(liveRow.id);
    deps.broadcastToLive(liveRow.id, 'live:viewers', { liveId: liveRow.id, viewerCount });
    res.json({ viewerCount });
  });

  app.post('/api/live/sessions/:id/viewers/heartbeat', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE live_viewers SET last_heartbeat_at = ?, is_active = 1, left_at = NULL WHERE live_id = ? AND user_id = ?`
    ).run(now, liveRow.id, req.userId!);
    const viewerCount = syncViewerCount(liveRow.id);
    res.json({ viewerCount });
  });

  app.post('/api/live/sessions/:id/viewers/leave', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    const now = new Date().toISOString();
    db.prepare('UPDATE live_viewers SET is_active = 0, left_at = ? WHERE live_id = ? AND user_id = ?').run(
      now,
      liveRow.id,
      req.userId!
    );
    const viewerCount = syncViewerCount(liveRow.id);
    deps.broadcastToLive(liveRow.id, 'live:viewers', { liveId: liveRow.id, viewerCount });
    res.json({ viewerCount });
  });

  // 8. Invitations & Participants management (Guests Mode)
  app.post('/api/live/sessions/:id/invitations', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!isLiveHost(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Seul l’hôte peut inviter des participants.' });
    }
    if (liveRow.status === 'ENDED' || liveRow.status === 'CANCELLED') {
      return res.status(400).json({ error: 'Impossible d’inviter sur un LIVE terminé ou annulé.' });
    }

    // Automatically upgrade mode to 'guests' when inviting
    if (liveRow.mode !== 'guests') {
      db.prepare("UPDATE live_sessions SET mode = 'guests', updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        liveRow.id
      );
    }

    const rawUsername = String(req.body?.username || '').trim().replace(/^@+/, '').toLowerCase();
    const rawUserId = String(req.body?.inviteeId || '').trim();
    const role = req.body?.role === 'cohost' ? 'cohost' : 'guest';
    const canPublishAudio = req.body?.canPublishAudio !== undefined ? Boolean(req.body.canPublishAudio) : true;
    const canPublishVideo = req.body?.canPublishVideo !== undefined ? Boolean(req.body.canPublishVideo) : true;
    const message = req.body?.message ? String(req.body.message).trim().slice(0, 240) : null;

    const target = rawUserId
      ? (db.prepare('SELECT * FROM profiles WHERE id = ?').get(rawUserId) as Record<string, any> | undefined)
      : (db.prepare('SELECT * FROM profiles WHERE username_lower = ?').get(rawUsername) as Record<string, any> | undefined);

    if (!target) return res.status(404).json({ error: 'Utilisateur BLOU introuvable.' });
    if (target.id === req.userId) return res.status(400).json({ error: 'Vous participez déjà à ce LIVE.' });
    if (isBlockedBetween(req.userId!, target.id)) {
      return res.status(403).json({ error: 'Invitation impossible avec cet utilisateur.' });
    }

    const existingPending = db
      .prepare("SELECT id FROM live_invitations WHERE live_id = ? AND invitee_id = ? AND status = 'pending'")
      .get(liveRow.id, target.id) as { id: string } | undefined;
    if (existingPending) {
      return res.status(409).json({ error: 'Une invitation est déjà en attente pour cet utilisateur.' });
    }

    const invId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO live_invitations (
        id, live_id, inviter_id, invitee_id, role, status, can_publish_audio, can_publish_video, message, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
    ).run(invId, liveRow.id, req.userId!, target.id, role, canPublishAudio ? 1 : 0, canPublishVideo ? 1 : 0, message, now);

    db.prepare(
      `INSERT INTO live_participants (
        id, live_id, user_id, role, status, can_publish_audio, can_publish_video, is_muted, is_camera_off, created_at
      ) VALUES (?, ?, ?, ?, 'invited', ?, ?, 0, 0, ?)
      ON CONFLICT(live_id, user_id) DO UPDATE SET
        role = excluded.role,
        status = 'invited',
        can_publish_audio = excluded.can_publish_audio,
        can_publish_video = excluded.can_publish_video`
    ).run(crypto.randomUUID(), liveRow.id, target.id, role, canPublishAudio ? 1 : 0, canPublishVideo ? 1 : 0, now);

    const invRow = db.prepare('SELECT * FROM live_invitations WHERE id = ?').get(invId) as Record<string, any>;
    const hydratedForTarget = hydrateInvitation(invRow, target.id);

    const inviter = db.prepare('SELECT first_name, last_name FROM profiles WHERE id = ?').get(req.userId!) as {
      first_name: string;
      last_name: string;
    };
    deps.sendToUser(target.id, 'live:invitation', hydratedForTarget);
    deps.createNotification(
      target.id,
      'live_invite',
      `Invitation BLOU LIVE`,
      `${inviter.first_name} ${inviter.last_name} vous invite à rejoindre « ${liveRow.title} »`,
      liveRow.id
    );

    const updated = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveRow.id) as Record<string, any>;
    const hydratedLive = hydrateLiveSession(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:participants', {
      liveId: liveRow.id,
      participants: hydratedLive.participants,
    });
    res.status(201).json({ invitation: hydrateInvitation(invRow, req.userId!), live: hydratedLive });
  });

  app.post('/api/live/invitations/:invitationId/respond', requireAuth, (req: AuthRequest, res) => {
    const invRow = db.prepare('SELECT * FROM live_invitations WHERE id = ?').get(req.params.invitationId) as
      | Record<string, any>
      | undefined;
    if (!invRow) return res.status(404).json({ error: 'Invitation introuvable.' });
    if (invRow.invitee_id !== req.userId) {
      return res.status(403).json({ error: 'Cette invitation ne vous est pas destinée.' });
    }
    if (invRow.status !== 'pending') {
      return res.status(400).json({ error: 'Cette invitation a déjà été traitée.' });
    }

    const action = req.body?.action === 'accept' ? 'accepted' : 'declined';
    const now = new Date().toISOString();

    db.prepare('UPDATE live_invitations SET status = ?, responded_at = ? WHERE id = ?').run(action, now, invRow.id);

    if (action === 'accepted') {
      db.prepare(
        `INSERT INTO live_participants (
          id, live_id, user_id, role, status, can_publish_audio, can_publish_video, is_muted, is_camera_off, joined_at, created_at
        ) VALUES (?, ?, ?, ?, 'joined', ?, ?, 0, 0, ?, ?)
        ON CONFLICT(live_id, user_id) DO UPDATE SET
          role = excluded.role,
          status = 'joined',
          can_publish_audio = excluded.can_publish_audio,
          can_publish_video = excluded.can_publish_video,
          joined_at = excluded.joined_at,
          left_at = NULL`
      ).run(
        crypto.randomUUID(),
        invRow.live_id,
        req.userId!,
        invRow.role,
        invRow.can_publish_audio,
        invRow.can_publish_video,
        now,
        now
      );
    } else {
      db.prepare("UPDATE live_participants SET status = 'left', left_at = ? WHERE live_id = ? AND user_id = ?").run(
        now,
        invRow.live_id,
        req.userId!
      );
    }

    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(invRow.live_id) as Record<string, any>;
    const hydratedLive = hydrateLiveSession(liveRow, req.userId!);
    deps.broadcastToLive(invRow.live_id, 'live:participants', {
      liveId: invRow.live_id,
      participants: hydratedLive.participants,
    });
    res.json({ status: action, live: hydratedLive });
  });

  app.patch('/api/live/sessions/:id/participants/:userId', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });

    const targetUserId = req.params.userId;
    const isSelf = targetUserId === req.userId;
    const host = isLiveHost(liveRow, req.userId!);
    if (!host && !isSelf) {
      return res.status(403).json({ error: 'Permission insuffisante.' });
    }

    const part = getParticipantRow(liveRow.id, targetUserId);
    if (!part) return res.status(404).json({ error: 'Participant introuvable.' });

    const nextCanAudio =
      host && req.body?.canPublishAudio !== undefined ? (req.body.canPublishAudio ? 1 : 0) : part.can_publish_audio;
    const nextCanVideo =
      host && req.body?.canPublishVideo !== undefined ? (req.body.canPublishVideo ? 1 : 0) : part.can_publish_video;
    const nextMuted = req.body?.isMuted !== undefined ? (req.body.isMuted ? 1 : 0) : part.is_muted;
    const nextCamOff = req.body?.isCameraOff !== undefined ? (req.body.isCameraOff ? 1 : 0) : part.is_camera_off;
    const nextRole =
      liveRow.creator_id === req.userId &&
      targetUserId !== liveRow.creator_id &&
      (req.body?.role === 'cohost' || req.body?.role === 'guest')
        ? req.body.role
        : part.role;

    db.prepare(
      `UPDATE live_participants SET
        role = ?, can_publish_audio = ?, can_publish_video = ?,
        is_muted = ?, is_camera_off = ?
       WHERE live_id = ? AND user_id = ?`
    ).run(nextRole, nextCanAudio, nextCanVideo, nextMuted, nextCamOff, liveRow.id, targetUserId);

    const updated = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveRow.id) as Record<string, any>;
    const hydratedLive = hydrateLiveSession(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:participants', {
      liveId: liveRow.id,
      participants: hydratedLive.participants,
    });
    res.json({ live: hydratedLive });
  });

  app.delete('/api/live/sessions/:id/participants/:userId', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });

    const targetUserId = req.params.userId;
    const isSelf = targetUserId === req.userId;
    const host = isLiveHost(liveRow, req.userId!);

    if (!host && !isSelf) {
      return res.status(403).json({ error: 'Seul l’hôte peut retirer un invité.' });
    }
    if (targetUserId === liveRow.creator_id) {
      return res.status(400).json({ error: 'Le créateur ne peut pas être retiré comme invité. Terminez le LIVE.' });
    }

    const now = new Date().toISOString();
    const nextStatus = isSelf ? 'left' : 'removed';
    db.prepare('UPDATE live_participants SET status = ?, left_at = ? WHERE live_id = ? AND user_id = ?').run(
      nextStatus,
      now,
      liveRow.id,
      targetUserId
    );
    db.prepare("UPDATE live_invitations SET status = 'revoked', responded_at = ? WHERE live_id = ? AND invitee_id = ? AND status = 'pending'").run(
      now,
      liveRow.id,
      targetUserId
    );

    const updated = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(liveRow.id) as Record<string, any>;
    const hydratedLive = hydrateLiveSession(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:participants', {
      liveId: liveRow.id,
      participants: hydratedLive.participants,
    });
    res.json({ live: hydratedLive });
  });

  // 9. Comments & Reactions (Supabase Realtime + WebSocket synced)
  app.get('/api/live/sessions/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }

    const rows = db
      .prepare(
        `SELECT * FROM live_comments
         WHERE live_id = ? AND is_deleted = 0
         ORDER BY created_at ASC
         LIMIT 120`
      )
      .all(liveRow.id) as Array<Record<string, any>>;

    res.json({ comments: rows.map((r) => hydrateComment(r, req.userId!)) });
  });

  app.post('/api/live/sessions/:id/comments', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    if (liveRow.status !== 'LIVE' && liveRow.status !== 'PAUSED') {
      return res.status(400).json({ error: 'Les commentaires sont ouverts uniquement pendant un LIVE actif.' });
    }

    const content = String(req.body?.content || '').trim();
    if (!content || content.length > 500) {
      return res.status(400).json({ error: 'Le commentaire doit contenir entre 1 et 500 caractères.' });
    }

    const commentId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO live_comments (id, live_id, user_id, content, is_pinned, is_deleted, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)'
    ).run(commentId, liveRow.id, req.userId!, content, now);

    const row = db.prepare('SELECT * FROM live_comments WHERE id = ?').get(commentId) as Record<string, any>;
    const hydrated = hydrateComment(row, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:comment', hydrated);
    res.status(201).json({ comment: hydrated });
  });

  app.patch('/api/live/sessions/:id/comments/:commentId/pin', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!isLiveHost(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Seul l’hôte peut épingler un commentaire.' });
    }
    const comment = db
      .prepare('SELECT * FROM live_comments WHERE id = ? AND live_id = ?')
      .get(req.params.commentId, liveRow.id) as Record<string, any> | undefined;
    if (!comment) return res.status(404).json({ error: 'Commentaire introuvable.' });

    const nextPinned = comment.is_pinned ? 0 : 1;
    if (nextPinned) {
      db.prepare('UPDATE live_comments SET is_pinned = 0 WHERE live_id = ?').run(liveRow.id);
    }
    db.prepare('UPDATE live_comments SET is_pinned = ? WHERE id = ?').run(nextPinned, comment.id);
    const updated = db.prepare('SELECT * FROM live_comments WHERE id = ?').get(comment.id) as Record<string, any>;
    const hydrated = hydrateComment(updated, req.userId!);
    deps.broadcastToLive(liveRow.id, 'live:comment:pinned', hydrated);
    res.json({ comment: hydrated });
  });

  app.delete('/api/live/sessions/:id/comments/:commentId', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    const comment = db
      .prepare('SELECT * FROM live_comments WHERE id = ? AND live_id = ?')
      .get(req.params.commentId, liveRow.id) as Record<string, any> | undefined;
    if (!comment) return res.status(404).json({ error: 'Commentaire introuvable.' });

    if (comment.user_id !== req.userId && !isLiveHost(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Permission insuffisante.' });
    }
    db.prepare('UPDATE live_comments SET is_deleted = 1, is_pinned = 0 WHERE id = ?').run(comment.id);
    deps.broadcastToLive(liveRow.id, 'live:comment:deleted', { liveId: liveRow.id, commentId: comment.id });
    res.json({ ok: true });
  });

  app.post('/api/live/sessions/:id/reactions', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    if (liveRow.status !== 'LIVE') {
      return res.status(400).json({ error: 'Les réactions sont disponibles lorsque le direct est actif.' });
    }

    const reaction = String(req.body?.reaction || '').trim();
    if (!ALLOWED_LIVE_REACTIONS.has(reaction)) {
      return res.status(400).json({ error: 'Réaction non prise en charge.' });
    }

    const reactionId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO live_reactions (id, live_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?, ?)').run(
      reactionId,
      liveRow.id,
      req.userId!,
      reaction,
      now
    );

    const summaryRows = db
      .prepare('SELECT reaction, COUNT(*) AS cnt FROM live_reactions WHERE live_id = ? GROUP BY reaction')
      .all(liveRow.id) as Array<{ reaction: string; cnt: number }>;
    const counts: Record<string, number> = {};
    for (const r of summaryRows) {
      counts[r.reaction] = Number(r.cnt || 0);
    }

    const eventPayload = {
      id: reactionId,
      liveId: liveRow.id,
      userId: req.userId!,
      reaction,
      counts,
      createdAt: now,
    };
    deps.broadcastToLive(liveRow.id, 'live:reaction', eventPayload);
    res.status(201).json(eventPayload);
  });

  // 10. Follow creator · Report LIVE · Schedule Reminder
  app.post('/api/live/creators/:userId/follow', requireAuth, (req: AuthRequest, res) => {
    const targetId = String(req.params.userId || '');
    if (!targetId || targetId === req.userId) {
      return res.status(400).json({ error: 'Créateur invalide.' });
    }
    const target = db.prepare('SELECT id FROM profiles WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Créateur introuvable.' });

    const existing = db
      .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .get(req.userId!, targetId);

    let isFollowing = false;
    if (existing) {
      db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(req.userId!, targetId);
      isFollowing = false;
    } else {
      db.prepare('INSERT INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
        req.userId!,
        targetId,
        new Date().toISOString()
      );
      isFollowing = true;
    }

    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?')
      .get(targetId) as { cnt: number };

    res.json({ isFollowing, followerCount: Number(countRow?.cnt || 0) });
  });

  app.post('/api/live/sessions/:id/reports', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }

    const reason = String(req.body?.reason || '').trim();
    const details = req.body?.details ? String(req.body.details).trim().slice(0, 600) : null;
    if (!reason) return res.status(400).json({ error: 'Veuillez sélectionner un motif de signalement.' });

    db.prepare(
      'INSERT INTO live_reports (id, live_id, reporter_id, reported_user_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      liveRow.id,
      req.userId!,
      liveRow.creator_id,
      reason,
      details,
      'open',
      new Date().toISOString()
    );

    res.status(201).json({ ok: true });
  });

  app.post('/api/live/sessions/:id/reminder', requireAuth, (req: AuthRequest, res) => {
    const scheduleRow = db.prepare('SELECT * FROM live_schedules WHERE live_id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!scheduleRow) return res.status(404).json({ error: 'Programmation introuvable.' });

    const existing = db
      .prepare('SELECT 1 FROM live_schedule_reminders WHERE schedule_id = ? AND user_id = ?')
      .get(scheduleRow.id, req.userId!);

    let hasReminder = false;
    if (existing) {
      db.prepare('DELETE FROM live_schedule_reminders WHERE schedule_id = ? AND user_id = ?').run(
        scheduleRow.id,
        req.userId!
      );
      hasReminder = false;
    } else {
      db.prepare('INSERT INTO live_schedule_reminders (schedule_id, user_id, created_at) VALUES (?, ?, ?)').run(
        scheduleRow.id,
        req.userId!,
        new Date().toISOString()
      );
      hasReminder = true;
    }

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM live_schedule_reminders WHERE schedule_id = ?')
      .get(scheduleRow.id) as { cnt: number };
    const reminderCount = Number(cntRow?.cnt || 0);
    db.prepare('UPDATE live_schedules SET reminder_count = ?, updated_at = ? WHERE id = ?').run(
      reminderCount,
      new Date().toISOString(),
      scheduleRow.id
    );

    res.json({ hasReminder, reminderCount });
  });

  // 11. Cheers / Star Gifts inside LIVE
  app.post('/api/live/sessions/:id/cheers', requireAuth, (req: AuthRequest, res) => {
    const liveRow = db.prepare('SELECT * FROM live_sessions WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!liveRow) return res.status(404).json({ error: 'LIVE introuvable.' });
    if (!canUserAccessLive(liveRow, req.userId!)) {
      return res.status(403).json({ error: 'Accès refusé.' });
    }
    if (liveRow.status !== 'LIVE') {
      return res.status(400).json({ error: 'Les encouragements sont disponibles pendant le LIVE.' });
    }

    const rawPoints = Number(req.body?.points || 10);
    const points = [10, 25, 50, 100].includes(rawPoints) ? rawPoints : 10;
    const label = String(req.body?.label || '★').slice(0, 12) || '★';
    const now = new Date().toISOString();
    const cheerId = crypto.randomUUID();

    db.prepare(
      'INSERT INTO live_cheers (id, live_id, sender_id, recipient_id, points, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(cheerId, liveRow.id, req.userId!, liveRow.creator_id, points, label, now);

    const senderRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any> | undefined;
    const totalRow = db
      .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM live_cheers WHERE live_id = ?')
      .get(liveRow.id) as { total: number };
    const creatorBadge = computeUserBadge(liveRow.creator_id);
    const senderBadge = computeUserBadge(req.userId!);

    const payload = {
      id: cheerId,
      liveId: liveRow.id,
      senderId: req.userId!,
      senderName: senderRow ? `${senderRow.first_name} ${senderRow.last_name}`.trim() : 'BLOU',
      senderAvatarUrl: senderRow ? formatProfile(senderRow, req.userId!).avatarUrl : null,
      senderBadge,
      points,
      label,
      cheerTotal: Number(totalRow?.total || 0),
      creatorBadge,
      createdAt: now,
    };

    deps.broadcastToLive(liveRow.id, 'live:cheer', payload);
    res.status(201).json(payload);
  });

  // 12. Real-time Stories in BLOU LIVE (24h ephemeral photo/video/text stories)
  app.get('/api/live/stories', requireAuth, (req: AuthRequest, res) => {
    const viewerId = req.userId!;
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare(
        `SELECT ls.* FROM live_stories ls
         WHERE ls.expires_at > ?
           AND NOT EXISTS (
             SELECT 1 FROM blocked_users b
             WHERE (b.blocker_id = ? AND b.blocked_id = ls.user_id) OR (b.blocker_id = ls.user_id AND b.blocked_id = ?)
           )
         ORDER BY (ls.user_id = ?) DESC, ls.created_at DESC
         LIMIT 60`
      )
      .all(nowIso, viewerId, viewerId, viewerId) as Array<Record<string, any>>;

    res.json({ stories: rows.map((r) => hydrateLiveStory(r, viewerId)) });
  });

  app.post('/api/live/stories', requireAuth, (req: AuthRequest, res) => {
    const rawMediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).trim() : null;
    const mediaType: 'image' | 'video' | 'text' =
      req.body?.mediaType === 'video' ? 'video' : req.body?.mediaType === 'text' ? 'text' : 'image';
    const caption = String(req.body?.caption || '').trim().slice(0, 280);
    const bgStyle = ['noir', 'slate', 'light'].includes(String(req.body?.bgStyle))
      ? String(req.body.bgStyle)
      : 'noir';

    if (mediaType !== 'text') {
      if (
        !rawMediaUrl ||
        !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(rawMediaUrl) ||
        (!resolveSafeUploadPath(rawMediaUrl) && !hasStoredFileBackup(rawMediaUrl))
      ) {
        return res.status(400).json({ error: 'Média de story invalide ou manquant.' });
      }
    } else if (!caption) {
      return res.status(400).json({ error: 'Écrivez un message pour publier une story texte.' });
    }

    const storyId = crypto.randomUUID();
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO live_stories (id, user_id, media_url, media_type, caption, bg_style, likes_count, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(storyId, req.userId!, rawMediaUrl, mediaType, caption, bgStyle, expiresAt, createdAt);

    const row = db.prepare('SELECT * FROM live_stories WHERE id = ?').get(storyId) as Record<string, any>;
    const hydrated = hydrateLiveStory(row, req.userId!);
    res.status(201).json({ story: hydrated });
  });

  app.post('/api/live/stories/:id/view', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare('SELECT * FROM live_stories WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!story) return res.status(404).json({ error: 'Story introuvable.' });

    db.prepare(
      `INSERT OR IGNORE INTO live_story_views (story_id, user_id, viewed_at) VALUES (?, ?, ?)`
    ).run(story.id, req.userId!, new Date().toISOString());

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM live_story_views WHERE story_id = ?')
      .get(story.id) as { cnt: number };

    res.json({ isViewed: true, viewCount: Number(cntRow?.cnt || 0) });
  });

  app.post('/api/live/stories/:id/like', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare('SELECT * FROM live_stories WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!story) return res.status(404).json({ error: 'Story introuvable.' });

    const existing = db
      .prepare('SELECT 1 FROM live_story_likes WHERE story_id = ? AND user_id = ?')
      .get(story.id, req.userId!);

    let isLiked = false;
    if (existing) {
      db.prepare('DELETE FROM live_story_likes WHERE story_id = ? AND user_id = ?').run(story.id, req.userId!);
      isLiked = false;
    } else {
      db.prepare('INSERT INTO live_story_likes (story_id, user_id, created_at) VALUES (?, ?, ?)').run(
        story.id,
        req.userId!,
        new Date().toISOString()
      );
      isLiked = true;
    }

    const cntRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM live_story_likes WHERE story_id = ?')
      .get(story.id) as { cnt: number };
    const likesCount = Number(cntRow?.cnt || 0);
    db.prepare('UPDATE live_stories SET likes_count = ? WHERE id = ?').run(likesCount, story.id);

    res.json({ isLiked, likesCount });
  });

  app.delete('/api/live/stories/:id', requireAuth, (req: AuthRequest, res) => {
    const story = db.prepare('SELECT * FROM live_stories WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!story) return res.status(404).json({ error: 'Story introuvable.' });
    if (story.user_id !== req.userId) {
      return res.status(403).json({ error: 'Seul l’auteur peut supprimer cette story.' });
    }
    db.prepare('DELETE FROM live_stories WHERE id = ?').run(story.id);
    res.json({ ok: true });
  });
}
