import crypto from 'node:crypto';
import { db } from './db.ts';
import { buildPermanentAvatarPublicUrl, hasStoredFileBackup, resolveSafeUploadPath } from './uploads.ts';

const BLOU_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateBlouIdCandidate(): string {
  const num = crypto.randomInt(100000, 1000000); // 6 digits, e.g. 482917
  return `BLOU-${num}`;
}

export function generateUniqueBlouId(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = generateBlouIdCandidate();
    const exists = db.prepare('SELECT 1 FROM profiles WHERE UPPER(blou_id) = UPPER(?)').get(candidate);
    if (!exists) return candidate;
  }
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = `BLOU-${crypto.randomInt(1000000, 10000000)}`;
    const exists = db.prepare('SELECT 1 FROM profiles WHERE UPPER(blou_id) = UPPER(?)').get(candidate);
    if (!exists) return candidate;
  }
  throw new Error('Impossible de générer un identifiant BLOU unique.');
}

export interface DbProfileRow {
  id: string;
  first_name: string;
  last_name: string;
  username: string;
  username_lower: string;
  blou_id?: string | null;
  email: string;
  phone: string | null;
  country_code: string;
  city: string | null;
  birth_date?: string | null;
  bio: string | null;
  avatar_url: string | null;
  is_online: number;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export function isContact(ownerId: string, otherId: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM user_contacts WHERE user_id = ? AND contact_user_id = ?')
    .get(ownerId, otherId);
  return Boolean(row);
}

export function isBlockedBetween(userA: string, userB: string): boolean {
  const row = db
    .prepare(
      'SELECT 1 FROM blocked_users WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

export function formatProfile(row: Record<string, any>, viewerId?: string) {
  const isOwner = viewerId === row.id;
  const settings = db
    .prepare(
      'SELECT privacy_photo, privacy_online, privacy_last_seen FROM user_settings WHERE user_id = ?'
    )
    .get(row.id) as { privacy_photo: string; privacy_online: string; privacy_last_seen: string } | undefined;

  const contact = viewerId && !isOwner ? isContact(row.id, viewerId) : false;

  const canSeePhoto =
    isOwner ||
    !settings ||
    settings.privacy_photo === 'everyone' ||
    (settings.privacy_photo === 'contacts' && contact);

  const canSeeOnline =
    isOwner ||
    !settings ||
    settings.privacy_online === 'everyone' ||
    (settings.privacy_online === 'contacts' && contact);

  const canSeeLastSeen =
    isOwner ||
    !settings ||
    settings.privacy_last_seen === 'everyone' ||
    (settings.privacy_last_seen === 'contacts' && contact);

  const rawAvatar = row.avatar_url ? String(row.avatar_url).trim() : null;
  const storageAvatarPublic = buildPermanentAvatarPublicUrl(row.avatar_storage_path);
  let resolvedAvatar: string | null = rawAvatar;
  if (rawAvatar && rawAvatar.startsWith('/uploads/')) {
    if (resolveSafeUploadPath(rawAvatar) || hasStoredFileBackup(rawAvatar)) {
      resolvedAvatar = rawAvatar;
    } else if (storageAvatarPublic) {
      resolvedAvatar = storageAvatarPublic;
    } else if (row.avatar_storage_path || (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)) {
      // Keep /uploads/... so handleServeUpload can recover & cache from Supabase Storage on request
      resolvedAvatar = rawAvatar;
    } else {
      resolvedAvatar = null;
    }
  } else if (!rawAvatar && storageAvatarPublic) {
    resolvedAvatar = storageAvatarPublic;
  }

  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    username: row.username,
    blouId: row.blou_id || '',
    ...(isOwner ? { email: row.email, phone: row.phone, birthDate: row.birth_date || null } : {}),
    countryCode: row.country_code,
    city: row.city || '',
    bio: row.bio || '',
    avatarUrl: canSeePhoto ? resolvedAvatar : null,
    isOnline: canSeeOnline ? Boolean(row.is_online) : false,
    lastSeenAt: canSeeLastSeen ? row.last_seen_at : null,
    createdAt: row.created_at,
  };
}

export function formatSettings(userId: string) {
  let row = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId) as Record<string, any> | undefined;
  if (!row) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)').run(userId, now);
    row = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId) as Record<string, any>;
  }
  return {
    userId: row.user_id,
    theme: row.theme,
    language: row.language,
    privacyPhoto: row.privacy_photo,
    privacyOnline: row.privacy_online,
    privacyLastSeen: row.privacy_last_seen,
    privacyGroupAdd: row.privacy_group_add,
    privacyContactMe: row.privacy_contact_me,
    privacyPhoneSearch: Boolean(row.privacy_phone_search),
    blouConnectEnabled: Boolean(row.blou_connect_enabled),
    manualMediaDownload: Boolean(row.manual_media_download),
    imageCompressionQuality: row.image_compression_quality,
    videoQuality: row.video_quality,
    notifyMessages: Boolean(row.notify_messages),
    notifyVoice: Boolean(row.notify_voice),
    notifyCalls: Boolean(row.notify_calls),
    notifyReactions: Boolean(row.notify_reactions),
    notifyCommunities: Boolean(row.notify_communities),
    appLockPinHash: Boolean(row.app_lock_pin_hash),
    biometricEnabled: Boolean(row.biometric_enabled),
  };
}

export function hydrateMessage(msgRow: Record<string, any>, viewerId: string) {
  const sender = db.prepare('SELECT * FROM profiles WHERE id = ?').get(msgRow.sender_id) as DbProfileRow | undefined;

  const attachments = db
    .prepare('SELECT id, message_id, file_name, mime_type, size_bytes, url, duration_sec FROM attachments WHERE message_id = ?')
    .all(msgRow.id)
    .map((a: any) => ({
      id: a.id,
      messageId: a.message_id,
      fileName: a.file_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      url: a.url,
      durationSec: a.duration_sec,
    }));

  const reactions = db
    .prepare('SELECT id, message_id, user_id, emoji, created_at FROM message_reactions WHERE message_id = ?')
    .all(msgRow.id)
    .map((r: any) => ({
      id: r.id,
      messageId: r.message_id,
      userId: r.user_id,
      emoji: r.emoji,
      createdAt: r.created_at,
    }));

  const receipts = db
    .prepare('SELECT message_id, user_id, status, updated_at FROM message_receipts WHERE message_id = ?')
    .all(msgRow.id)
    .map((r: any) => ({
      messageId: r.message_id,
      userId: r.user_id,
      status: r.status,
      updatedAt: r.updated_at,
    }));

  let replyPreview = null;
  if (msgRow.reply_to_id) {
    const replyRow = db
      .prepare(
        `SELECT m.id, m.content, m.type, m.is_deleted_for_all, p.first_name, p.last_name
         FROM messages m JOIN profiles p ON p.id = m.sender_id WHERE m.id = ?`
      )
      .get(msgRow.reply_to_id) as Record<string, any> | undefined;
    if (replyRow) {
      replyPreview = {
        id: replyRow.id,
        senderName: `${replyRow.first_name} ${replyRow.last_name}`.trim(),
        content: replyRow.is_deleted_for_all ? 'Message supprimé' : replyRow.content,
        type: replyRow.type,
      };
    }
  }

  const starred = Boolean(
    db.prepare('SELECT 1 FROM starred_messages WHERE message_id = ? AND user_id = ?').get(msgRow.id, viewerId)
  );

  // Determine aggregate delivery status for sender's view
  let status: 'sent' | 'delivered' | 'read' = 'sent';
  const otherReceipts = receipts.filter((r) => r.userId !== msgRow.sender_id);
  if (otherReceipts.some((r) => r.status === 'read')) {
    status = 'read';
  } else if (otherReceipts.some((r) => r.status === 'delivered')) {
    status = 'delivered';
  }

  return {
    id: msgRow.id,
    clientMessageId: msgRow.client_message_id,
    conversationId: msgRow.conversation_id,
    senderId: msgRow.sender_id,
    senderName: sender ? `${sender.first_name} ${sender.last_name}`.trim() : 'Utilisateur',
    senderUsername: sender?.username || '',
    senderAvatar: sender ? formatProfile(sender, viewerId).avatarUrl : null,
    type: msgRow.type,
    content: msgRow.is_deleted_for_all ? '' : msgRow.content,
    replyToId: msgRow.reply_to_id,
    replyPreview,
    forwardedFromId: msgRow.forwarded_from_id,
    isEdited: Boolean(msgRow.is_edited),
    isDeletedForAll: Boolean(msgRow.is_deleted_for_all),
    isPinned: Boolean(msgRow.is_pinned),
    isStarred: starred,
    status,
    attachments: msgRow.is_deleted_for_all ? [] : attachments,
    reactions,
    receipts,
    createdAt: msgRow.created_at,
    updatedAt: msgRow.updated_at,
  };
}

export function hydrateConversation(convId: string, viewerId: string) {
  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, any> | undefined;
  if (!conv) return null;

  const memberRows = db
    .prepare(
      `SELECT cm.user_id, cm.role, cm.joined_at, p.*
       FROM conversation_members cm
       JOIN profiles p ON p.id = cm.user_id
       WHERE cm.conversation_id = ?`
    )
    .all(convId) as Array<Record<string, any>>;

  const members = memberRows.map((m) => ({
    userId: m.user_id,
    role: m.role,
    joinedAt: m.joined_at,
    profile: formatProfile(m as DbProfileRow, viewerId),
  }));

  const lastMsgRow = db
    .prepare(
      `SELECT * FROM messages m
       WHERE m.conversation_id = ?
       AND NOT EXISTS (SELECT 1 FROM deleted_messages_for_user d WHERE d.message_id = m.id AND d.user_id = ?)
       ORDER BY m.created_at DESC LIMIT 1`
    )
    .get(convId, viewerId) as Record<string, any> | undefined;

  const unreadRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM messages m
       WHERE m.conversation_id = ?
       AND m.sender_id != ?
       AND NOT EXISTS (
         SELECT 1 FROM message_receipts mr
         WHERE mr.message_id = m.id AND mr.user_id = ? AND mr.status = 'read'
       )
       AND NOT EXISTS (
         SELECT 1 FROM deleted_messages_for_user d WHERE d.message_id = m.id AND d.user_id = ?
       )`
    )
    .get(convId, viewerId, viewerId, viewerId) as { cnt: number };

  return {
    id: conv.id,
    type: conv.type,
    title: conv.title,
    avatarUrl: conv.avatar_url,
    communityId: conv.community_id,
    channelId: conv.channel_id,
    members,
    lastMessage: lastMsgRow ? hydrateMessage(lastMsgRow, viewerId) : null,
    unreadCount: unreadRow?.cnt || 0,
    updatedAt: conv.updated_at,
    createdAt: conv.created_at,
  };
}
