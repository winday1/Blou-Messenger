import path from 'node:path';
import { db } from './db.ts';
import { generateUniqueBlouId } from './helpers.ts';
import { buildPermanentAvatarPublicUrl, hasStoredFileBackup, resolveSafeUploadPath } from './uploads.ts';

function getServiceEnv() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://igcjemnfrtrpieiwknhm.supabase.co').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnY2plbW5mcnRycGllaXdrbmhtIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdQiOjE3NDEyNDk3NDgsImV4cCI6MjA1Njg5NTc0OH0.dummy';
  return {
    configured: Boolean(supabaseUrl && serviceKey),
    supabaseUrl,
    serviceKey,
  };
}

function serviceHeaders(serviceKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function isUsableLocalOrRemoteAvatar(url: string | null | undefined): boolean {
  if (!url || !url.trim()) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/uploads/')) {
    return Boolean(resolveSafeUploadPath(trimmed) || hasStoredFileBackup(trimmed));
  }
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:image/');
}

function resolveAttachmentUrlFromRemote(storagePath: string): string {
  const trimmed = String(storagePath || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const baseName = path.basename(trimmed);
  if (baseName) {
    return `/uploads/${baseName}`;
  }
  return trimmed;
}

const RECEIPT_RANK: Record<string, number> = {
  sent: 1,
  delivered: 2,
  read: 3,
};

export async function ensureAuthUserAndProfileInSupabase(userId: string): Promise<boolean> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !userId) return false;

  const profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId) as Record<string, any> | undefined;
  if (!profile) return false;

  try {
    // Check if remote profile already exists (fallback without avatar_storage_path if migration pending)
    let checkRes = await fetch(
      `${supabaseUrl}/rest/v1/profiles?select=id,avatar_url,avatar_storage_path&id=eq.${encodeURIComponent(userId)}&limit=1`,
      {
        headers: serviceHeaders(serviceKey),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (checkRes.status === 400) {
      checkRes = await fetch(
        `${supabaseUrl}/rest/v1/profiles?select=id,avatar_url&id=eq.${encodeURIComponent(userId)}&limit=1`,
        {
          headers: serviceHeaders(serviceKey),
          signal: AbortSignal.timeout(4000),
        }
      );
    }
    let remoteExisting: { id?: string; avatar_url?: string | null; avatar_storage_path?: string | null } | undefined;
    if (checkRes.ok) {
      const rows = (await checkRes.json()) as Array<{
        id?: string;
        avatar_url?: string | null;
        avatar_storage_path?: string | null;
      }>;
      remoteExisting = rows[0];
    }

    if (!remoteExisting?.id) {
      // Ensure auth.users row exists before inserting into public.profiles (FK auth.users)
      const authCheck = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        headers: serviceHeaders(serviceKey),
        signal: AbortSignal.timeout(4000),
      });
      if (!authCheck.ok && profile.email && !String(profile.email).endsWith('.local')) {
        await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
          method: 'POST',
          headers: serviceHeaders(serviceKey),
          body: JSON.stringify({
            id: userId,
            email: profile.email,
            email_confirm: true,
            user_metadata: {
              first_name: profile.first_name,
              last_name: profile.last_name,
              username: profile.username,
            },
          }),
          signal: AbortSignal.timeout(4000),
        }).catch(() => {});
      }
    }

    const storagePublic = buildPermanentAvatarPublicUrl(profile.avatar_storage_path);
    const localUsableAvatar = storagePublic || (isUsableLocalOrRemoteAvatar(profile.avatar_url) ? profile.avatar_url : null);

    const payload: Record<string, any> = {
      id: profile.id,
      first_name: profile.first_name,
      last_name: profile.last_name,
      username: profile.username,
      email: profile.email || `${profile.id}@blou.local`,
      country_code: profile.country_code || 'CD',
      city: profile.city || '',
      bio: profile.bio || '',
      is_online: Boolean(profile.is_online),
      last_seen_at: profile.last_seen_at || profile.updated_at || new Date().toISOString(),
      updated_at: profile.updated_at || new Date().toISOString(),
    };
    if (profile.birth_date) payload.birth_date = profile.birth_date;
    if (profile.phone !== undefined && profile.phone !== null) payload.phone = profile.phone;
    if (localUsableAvatar) {
      payload.avatar_url = localUsableAvatar;
    } else if (!remoteExisting?.avatar_url && profile.avatar_url === null) {
      payload.avatar_url = null;
    }
    if (profile.avatar_storage_path) {
      payload.avatar_storage_path = profile.avatar_storage_path;
    }

    let upsertRes = await fetch(`${supabaseUrl}/rest/v1/profiles?on_conflict=id`, {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    if (upsertRes.status === 400 && 'avatar_storage_path' in payload) {
      const { avatar_storage_path: _omit, ...fallbackPayload } = payload;
      upsertRes = await fetch(`${supabaseUrl}/rest/v1/profiles?on_conflict=id`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(fallbackPayload),
        signal: AbortSignal.timeout(4000),
      });
    }
    return upsertRes.ok;
  } catch {
    return false;
  }
}

export async function syncConversationToSupabase(convId: string): Promise<boolean> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !convId) return false;

  const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, any> | undefined;
  if (!conv) return false;

  const members = db
    .prepare('SELECT id, conversation_id, user_id, role, joined_at FROM conversation_members WHERE conversation_id = ?')
    .all(convId) as Array<Record<string, any>>;

  try {
    await Promise.all(members.map((m) => ensureAuthUserAndProfileInSupabase(m.user_id)));

    const convRes = await fetch(`${supabaseUrl}/rest/v1/conversations?on_conflict=id`, {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({
        id: conv.id,
        type: conv.type,
        title: conv.title || null,
        avatar_url: conv.avatar_url || null,
        community_id: conv.community_id || null,
        channel_id: conv.channel_id || null,
        created_by: conv.created_by || null,
        created_at: conv.created_at,
        updated_at: conv.updated_at,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!convRes.ok) return false;

    if (members.length > 0) {
      const memRes = await fetch(`${supabaseUrl}/rest/v1/conversation_members?on_conflict=conversation_id,user_id`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(
          members.map((m) => ({
            id: m.id,
            conversation_id: m.conversation_id,
            user_id: m.user_id,
            role: m.role || 'member',
            joined_at: m.joined_at,
          }))
        ),
        signal: AbortSignal.timeout(4000),
      });
      if (!memRes.ok) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function syncMessageToSupabase(msgId: string): Promise<boolean> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !msgId) return false;

  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, any> | undefined;
  if (!msg) return false;

  try {
    const convOk = await syncConversationToSupabase(msg.conversation_id);
    if (!convOk) return false;

    const msgRes = await fetch(`${supabaseUrl}/rest/v1/messages?on_conflict=id`, {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({
        id: msg.id,
        client_message_id: msg.client_message_id || null,
        conversation_id: msg.conversation_id,
        sender_id: msg.sender_id,
        type: msg.type,
        content: msg.content || '',
        reply_to_id: msg.reply_to_id || null,
        forwarded_from_id: msg.forwarded_from_id || null,
        is_edited: Boolean(msg.is_edited),
        is_deleted_for_all: Boolean(msg.is_deleted_for_all),
        is_pinned: Boolean(msg.is_pinned),
        created_at: msg.created_at,
        updated_at: msg.updated_at,
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!msgRes.ok) return false;

    const attachments = db
      .prepare('SELECT * FROM attachments WHERE message_id = ?')
      .all(msgId) as Array<Record<string, any>>;

    if (attachments.length > 0) {
      await fetch(`${supabaseUrl}/rest/v1/attachments?on_conflict=id`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(
          attachments.map((att) => ({
            id: att.id,
            message_id: att.message_id,
            file_name: att.file_name,
            mime_type: att.mime_type,
            size_bytes: Number(att.size_bytes || 0),
            storage_path: att.storage_path || att.url || '',
            duration_sec: att.duration_sec !== null && att.duration_sec !== undefined ? Number(att.duration_sec) : null,
            created_at: msg.created_at,
          }))
        ),
        signal: AbortSignal.timeout(4000),
      }).catch(() => {});
    }

    const receipts = db
      .prepare('SELECT * FROM message_receipts WHERE message_id = ?')
      .all(msgId) as Array<Record<string, any>>;

    if (receipts.length > 0) {
      await fetch(`${supabaseUrl}/rest/v1/message_receipts?on_conflict=message_id,user_id`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(
          receipts.map((r) => ({
            message_id: r.message_id,
            user_id: r.user_id,
            status: r.status,
            updated_at: r.updated_at,
          }))
        ),
        signal: AbortSignal.timeout(4000),
      }).catch(() => {});
    }

    await fetch(`${supabaseUrl}/rest/v1/conversations?id=eq.${encodeURIComponent(msg.conversation_id)}`, {
      method: 'PATCH',
      headers: serviceHeaders(serviceKey, { Prefer: 'return=minimal' }),
      body: JSON.stringify({ updated_at: msg.updated_at }),
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

export async function syncMessageMutationToSupabase(
  msgId: string,
  patch: Partial<{ content: string; is_edited: boolean; is_deleted_for_all: boolean; is_pinned: boolean; updated_at: string }>
): Promise<void> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !msgId) return;

  try {
    await fetch(`${supabaseUrl}/rest/v1/messages?id=eq.${encodeURIComponent(msgId)}`, {
      method: 'PATCH',
      headers: serviceHeaders(serviceKey, { Prefer: 'return=minimal' }),
      body: JSON.stringify(patch),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-fatal
  }
}

export async function syncMessageReactionToSupabase(params: {
  action: 'insert' | 'delete';
  id?: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt?: string;
}): Promise<void> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured) return;

  try {
    if (params.action === 'delete') {
      await fetch(
        `${supabaseUrl}/rest/v1/message_reactions?message_id=eq.${encodeURIComponent(params.messageId)}&user_id=eq.${encodeURIComponent(params.userId)}&emoji=eq.${encodeURIComponent(params.emoji)}`,
        {
          method: 'DELETE',
          headers: serviceHeaders(serviceKey),
          signal: AbortSignal.timeout(4000),
        }
      );
    } else {
      await fetch(`${supabaseUrl}/rest/v1/message_reactions?on_conflict=message_id,user_id,emoji`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({
          id: params.id,
          message_id: params.messageId,
          user_id: params.userId,
          emoji: params.emoji,
          created_at: params.createdAt || new Date().toISOString(),
        }),
        signal: AbortSignal.timeout(4000),
      });
    }
  } catch {
    // Non-fatal
  }
}

export async function syncMessageReceiptToSupabase(
  messageId: string,
  userId: string,
  status: 'sent' | 'delivered' | 'read',
  updatedAt: string
): Promise<void> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured) return;

  try {
    await fetch(`${supabaseUrl}/rest/v1/message_receipts?on_conflict=message_id,user_id`, {
      method: 'POST',
      headers: serviceHeaders(serviceKey, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify({
        message_id: messageId,
        user_id: userId,
        status,
        updated_at: updatedAt,
      }),
      signal: AbortSignal.timeout(3500),
    });
  } catch {
    // Non-fatal
  }
}

function mergeRemoteProfileIntoLocal(sr: Record<string, any>) {
  if (!sr?.id) return;
  const now = new Date().toISOString();
  const remotePublicFromPath = buildPermanentAvatarPublicUrl(sr.avatar_storage_path);
  const remoteAvatar = remotePublicFromPath || (sr.avatar_url ? String(sr.avatar_url).trim() : null);

  const existing = db.prepare('SELECT * FROM profiles WHERE id = ?').get(sr.id) as Record<string, any> | undefined;
  if (!existing) {
    const assignedBlouId = generateUniqueBlouId();
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, password_hash, password_salt, email_verified, created_at)
       VALUES (?, ?, 'supabase-managed', 'supabase-managed', 1, ?)`
    ).run(sr.id, sr.email || `${sr.id}@supabase.blou.local`, sr.created_at || now);

    db.prepare(
      `INSERT OR IGNORE INTO profiles (
         id, first_name, last_name, username, username_lower, blou_id, email,
         country_code, city, bio, avatar_url, avatar_storage_path, is_online, last_seen_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      sr.id,
      sr.first_name || 'Membre',
      sr.last_name || 'BLOU',
      sr.username || 'blou',
      String(sr.username || 'blou').toLowerCase(),
      assignedBlouId,
      sr.email || '',
      sr.country_code || 'CD',
      sr.city || '',
      sr.bio || '',
      remoteAvatar,
      sr.avatar_storage_path || null,
      sr.is_online ? 1 : 0,
      sr.last_seen_at || null,
      sr.created_at || now,
      sr.updated_at || now
    );
    return;
  }

  // Merge non-destructively: update storage path and recover/upgrade avatar if local is dead or remote is newer
  const localHasUsable = isUsableLocalOrRemoteAvatar(existing.avatar_url);
  const remoteIsNewer = sr.updated_at && existing.updated_at && String(sr.updated_at) > String(existing.updated_at);
  const nextAvatar =
    remoteAvatar && (!localHasUsable || (remoteIsNewer && isUsableLocalOrRemoteAvatar(remoteAvatar)))
      ? remoteAvatar
      : existing.avatar_url;
  const nextStoragePath = sr.avatar_storage_path || existing.avatar_storage_path || null;

  db.prepare(
    `UPDATE profiles SET
       first_name = COALESCE(NULLIF(?, ''), first_name),
       last_name = COALESCE(NULLIF(?, ''), last_name),
       avatar_url = COALESCE(?, avatar_url),
       avatar_storage_path = COALESCE(?, avatar_storage_path),
       updated_at = COALESCE(?, updated_at)
     WHERE id = ?`
  ).run(
    sr.first_name || null,
    sr.last_name || null,
    nextAvatar || null,
    nextStoragePath,
    remoteIsNewer ? sr.updated_at : existing.updated_at,
    sr.id
  );
}

export async function findDirectConversationInSupabase(userA: string, userB: string): Promise<string | null> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !userA || !userB) return null;

  try {
    const aRes = await fetch(
      `${supabaseUrl}/rest/v1/conversation_members?select=conversation_id&user_id=eq.${encodeURIComponent(userA)}`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4000) }
    );
    if (!aRes.ok) return null;
    const aRows = (await aRes.json()) as Array<{ conversation_id: string }>;
    if (aRows.length === 0) return null;

    const convIds = aRows.map((r) => r.conversation_id);
    const inList = convIds.map((id) => `"${id}"`).join(',');

    const bRes = await fetch(
      `${supabaseUrl}/rest/v1/conversation_members?select=conversation_id&user_id=eq.${encodeURIComponent(userB)}&conversation_id=in.(${encodeURIComponent(inList)})`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4000) }
    );
    if (!bRes.ok) return null;
    const bRows = (await bRes.json()) as Array<{ conversation_id: string }>;
    if (bRows.length === 0) return null;

    const sharedIds = bRows.map((r) => r.conversation_id);
    const sharedIn = sharedIds.map((id) => `"${id}"`).join(',');
    const cRes = await fetch(
      `${supabaseUrl}/rest/v1/conversations?select=*&type=eq.direct&id=in.(${encodeURIComponent(sharedIn)})&limit=1`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4000) }
    );
    if (!cRes.ok) return null;
    const convs = (await cRes.json()) as Array<Record<string, any>>;
    const found = convs[0];
    if (!found?.id) return null;

    await hydrateConversationsFromSupabase(userA);
    return found.id;
  } catch {
    return null;
  }
}

export async function hydrateConversationsFromSupabase(userId: string): Promise<void> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !userId) return;

  try {
    const memRes = await fetch(
      `${supabaseUrl}/rest/v1/conversation_members?select=conversation_id&user_id=eq.${encodeURIComponent(userId)}`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4500) }
    );
    if (!memRes.ok) return;
    const myMemberships = (await memRes.json()) as Array<{ conversation_id: string }>;
    if (myMemberships.length === 0) return;

    const convIds = myMemberships.map((m) => m.conversation_id);
    const convIn = convIds.map((id) => `"${id}"`).join(',');

    const [convsRes, allMemRes] = await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/conversations?select=*&id=in.(${encodeURIComponent(convIn)})`, {
        headers: serviceHeaders(serviceKey),
        signal: AbortSignal.timeout(4500),
      }),
      fetch(`${supabaseUrl}/rest/v1/conversation_members?select=*&conversation_id=in.(${encodeURIComponent(convIn)})`, {
        headers: serviceHeaders(serviceKey),
        signal: AbortSignal.timeout(4500),
      }),
    ]);

    if (!convsRes.ok || !allMemRes.ok) return;
    const convs = (await convsRes.json()) as Array<Record<string, any>>;
    const allMembers = (await allMemRes.json()) as Array<Record<string, any>>;

    const userIds = Array.from(new Set(allMembers.map((m) => m.user_id).filter(Boolean)));
    if (userIds.length > 0) {
      const userIn = userIds.map((id) => `"${id}"`).join(',');
      let profRes = await fetch(
        `${supabaseUrl}/rest/v1/profiles?select=id,first_name,last_name,username,email,country_code,city,bio,avatar_url,avatar_storage_path,is_online,last_seen_at,created_at,updated_at&id=in.(${encodeURIComponent(userIn)})`,
        { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4500) }
      );
      if (profRes.status === 400) {
        profRes = await fetch(
          `${supabaseUrl}/rest/v1/profiles?select=id,first_name,last_name,username,email,country_code,city,bio,avatar_url,is_online,last_seen_at,created_at,updated_at&id=in.(${encodeURIComponent(userIn)})`,
          { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4500) }
        );
      }
      if (profRes.ok) {
        const profiles = (await profRes.json()) as Array<Record<string, any>>;
        for (const p of profiles) {
          mergeRemoteProfileIntoLocal(p);
        }
      }
    }

    for (const c of convs) {
      db.prepare(
        `INSERT OR IGNORE INTO conversations (id, type, title, avatar_url, community_id, channel_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        c.id,
        c.type,
        c.title || null,
        c.avatar_url || null,
        c.community_id || null,
        c.channel_id || null,
        c.created_by || null,
        c.created_at,
        c.updated_at
      );
      db.prepare(
        `UPDATE conversations SET
           title = COALESCE(?, title),
           avatar_url = COALESCE(?, avatar_url),
           updated_at = CASE WHEN ? > updated_at THEN ? ELSE updated_at END
         WHERE id = ?`
      ).run(c.title || null, c.avatar_url || null, c.updated_at, c.updated_at, c.id);
    }

    for (const m of allMembers) {
      db.prepare(
        `INSERT OR IGNORE INTO conversation_members (id, conversation_id, user_id, role, joined_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(m.id, m.conversation_id, m.user_id, m.role || 'member', m.joined_at);
    }

    // Hydrate recent messages across user's conversations so lastMessage previews & unread counts survive wipes
    const recentMsgsRes = await fetch(
      `${supabaseUrl}/rest/v1/messages?select=*,attachments(*),message_reactions(*),message_receipts(*)&conversation_id=in.(${encodeURIComponent(convIn)})&order=created_at.desc&limit=100`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(5000) }
    );
    if (recentMsgsRes.ok) {
      const recentMsgs = (await recentMsgsRes.json()) as Array<Record<string, any>>;
      mergeRemoteMessagesIntoLocal(recentMsgs);
    }
  } catch {
    // Non-fatal: local SQLite remains available
  }
}

function mergeRemoteMessagesIntoLocal(remoteMessages: Array<Record<string, any>>) {
  if (!Array.isArray(remoteMessages) || remoteMessages.length === 0) return;

  // Insert chronologically so self-referential reply_to_id FKs resolve cleanly
  const ordered = [...remoteMessages].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));

  for (const rm of ordered) {
    if (!rm?.id || !rm.conversation_id || !rm.sender_id) continue;

    // Ensure sender exists locally before FK insert
    const localSender = db.prepare('SELECT id FROM profiles WHERE id = ?').get(rm.sender_id);
    if (!localSender) continue;

    db.prepare(
      `INSERT OR IGNORE INTO messages (
         id, client_message_id, conversation_id, sender_id, type, content,
         reply_to_id, forwarded_from_id, is_edited, is_deleted_for_all, is_pinned, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      rm.id,
      rm.client_message_id || null,
      rm.conversation_id,
      rm.sender_id,
      rm.type || 'text',
      rm.content || '',
      rm.reply_to_id || null,
      rm.forwarded_from_id || null,
      rm.is_edited ? 1 : 0,
      rm.is_deleted_for_all ? 1 : 0,
      rm.is_pinned ? 1 : 0,
      rm.created_at,
      rm.updated_at || rm.created_at
    );

    const localMsg = db.prepare('SELECT updated_at FROM messages WHERE id = ?').get(rm.id) as
      | { updated_at: string }
      | undefined;
    if (localMsg && rm.updated_at && String(rm.updated_at) > String(localMsg.updated_at)) {
      db.prepare(
        `UPDATE messages SET content = ?, is_edited = ?, is_deleted_for_all = ?, is_pinned = ?, updated_at = ? WHERE id = ?`
      ).run(
        rm.content || '',
        rm.is_edited ? 1 : 0,
        rm.is_deleted_for_all ? 1 : 0,
        rm.is_pinned ? 1 : 0,
        rm.updated_at,
        rm.id
      );
    }

    if (Array.isArray(rm.attachments)) {
      for (const att of rm.attachments) {
        if (!att?.id) continue;
        db.prepare(
          `INSERT OR IGNORE INTO attachments (id, message_id, file_name, mime_type, size_bytes, url, storage_path, duration_sec)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          att.id,
          rm.id,
          att.file_name || 'fichier',
          att.mime_type || 'application/octet-stream',
          Number(att.size_bytes || 0),
          resolveAttachmentUrlFromRemote(att.storage_path || ''),
          att.storage_path || null,
          att.duration_sec !== null && att.duration_sec !== undefined ? Number(att.duration_sec) : null
        );
      }
    }

    if (Array.isArray(rm.message_reactions)) {
      for (const r of rm.message_reactions) {
        if (!r?.id || !r.user_id || !r.emoji) continue;
        db.prepare(
          `INSERT OR IGNORE INTO message_reactions (id, message_id, user_id, emoji, created_at)
           VALUES (?, ?, ?, ?, ?)`
        ).run(r.id, rm.id, r.user_id, r.emoji, r.created_at || rm.created_at);
      }
    }

    if (Array.isArray(rm.message_receipts)) {
      for (const rec of rm.message_receipts) {
        if (!rec?.user_id || !rec.status) continue;
        const existingRec = db
          .prepare('SELECT status FROM message_receipts WHERE message_id = ? AND user_id = ?')
          .get(rm.id, rec.user_id) as { status: string } | undefined;
        const curRank = existingRec ? RECEIPT_RANK[existingRec.status] || 0 : 0;
        const nextRank = RECEIPT_RANK[rec.status] || 0;
        if (nextRank > curRank) {
          db.prepare(
            `INSERT OR REPLACE INTO message_receipts (message_id, user_id, status, updated_at)
             VALUES (?, ?, ?, ?)`
          ).run(rm.id, rec.user_id, rec.status, rec.updated_at || rm.updated_at || rm.created_at);
        }
      }
    }
  }
}

export async function hydrateConversationMessagesFromSupabase(convId: string): Promise<void> {
  const { configured, supabaseUrl, serviceKey } = getServiceEnv();
  if (!configured || !convId) return;

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/messages?select=*,attachments(*),message_reactions(*),message_receipts(*)&conversation_id=eq.${encodeURIComponent(convId)}&order=created_at.desc&limit=100`,
      { headers: serviceHeaders(serviceKey), signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return;
    const rows = (await res.json()) as Array<Record<string, any>>;
    mergeRemoteMessagesIntoLocal(rows);
  } catch {
    // Non-fatal
  }
}
