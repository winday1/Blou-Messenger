import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type AuthRequest,
  createSession,
  generateSixDigitCode,
  hashPassword,
  hashToken,
  requireAuth,
  validatePasswordRequirements,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import { db } from './server/db.ts';
import {
  formatProfile,
  formatSettings,
  generateUniqueBlouId,
  hydrateConversation,
  hydrateMessage,
  isBlockedBetween,
  isContact,
} from './server/helpers.ts';
import { hasBackendEmailTransport, sendBlouOtpEmail } from './server/mailer.ts';
import { enrichUserWithConnection, registerConnectionRoutes } from './server/connections.ts';
import { registerLiveRoutes } from './server/live.ts';
import {
  buildSafeUploadWritePath,
  buildPermanentAvatarPublicUrl,
  fetchFromSupabaseStorage,
  getStoredFileBackup,
  hasStoredFileBackup,
  normalizeMediaMime,
  persistStoredFileBackup,
  resolveSafeUploadPath,
  resolveServedMimeType,
  serveFileWithByteRanges,
  uploadBufferToSupabaseAvatar,
  uploadFileToSupabaseStorage,
  uploadMiddleware,
  uploadsDir,
  type UploadPurpose,
} from './server/uploads.ts';
import {
  ensureAuthUserAndProfileInSupabase,
  findDirectConversationInSupabase,
  hydrateConversationMessagesFromSupabase,
  hydrateConversationsFromSupabase,
  syncConversationToSupabase,
  syncMessageMutationToSupabase,
  syncMessageReactionToSupabase,
  syncMessageReceiptToSupabase,
  syncMessageToSupabase,
} from './server/supabaseSync.ts';

dotenv.config();

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '5mb' }));

// Explicit CORS middleware for Capacitor and authorized origins
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOrigins = [
    'capacitor://localhost',
    'http://localhost',
    'https://localhost',
    'http://localhost:3000',
    'http://localhost:5173',
  ];
  if (
    origin &&
    (allowedOrigins.includes(origin) ||
      origin.endsWith('.run.app') ||
      origin.endsWith('.vercel.app') ||
      origin.startsWith('http://127.0.0.1') ||
      origin.startsWith('http://localhost'))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Track active WebSocket connections per userId and subscribed live rooms
const userSockets = new Map<string, Set<WebSocket>>();
const liveRoomSubscribers = new Map<string, Map<WebSocket, string>>();

function sendToUser(userId: string, event: string, payload: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToLive(liveId: string, event: string, payload: unknown, excludeUserId?: string) {
  const subscribers = liveRoomSubscribers.get(liveId);
  if (!subscribers) return;
  const serialized = JSON.stringify({ event, payload });
  for (const [ws, subscriberUserId] of subscribers.entries()) {
    if (excludeUserId && subscriberUserId === excludeUserId) continue;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToConversation(conversationId: string, event: string, payload: unknown, excludeUserId?: string) {
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(conversationId) as Array<{ user_id: string }>;
  for (const m of members) {
    if (excludeUserId && m.user_id === excludeUserId) continue;
    sendToUser(m.user_id, event, payload);
  }
}

const TYPING_TTL_MS = 5000;
const activeTypingByConv = new Map<
  string,
  Map<string, { timer: ReturnType<typeof setTimeout>; sockets: Set<WebSocket> }>
>();

function clearTypingForUserInConv(convId: string, userId: string, notifyPeers = true) {
  const convMap = activeTypingByConv.get(convId);
  if (!convMap) return;
  const entry = convMap.get(userId);
  if (!entry) return;
  clearTimeout(entry.timer);
  convMap.delete(userId);
  if (convMap.size === 0) {
    activeTypingByConv.delete(convId);
  }
  if (notifyPeers) {
    broadcastToConversation(convId, 'typing:stop', { conversationId: convId, userId }, userId);
  }
}

function markTypingStart(convId: string, userId: string, ws: WebSocket) {
  let convMap = activeTypingByConv.get(convId);
  if (!convMap) {
    convMap = new Map();
    activeTypingByConv.set(convId, convMap);
  }
  const existing = convMap.get(userId);
  const sockets = existing ? existing.sockets : new Set<WebSocket>();
  if (existing) {
    clearTimeout(existing.timer);
  }
  sockets.add(ws);
  const timer = setTimeout(() => {
    clearTypingForUserInConv(convId, userId, true);
  }, TYPING_TTL_MS);
  convMap.set(userId, { timer, sockets });
  broadcastToConversation(convId, 'typing:start', { conversationId: convId, userId }, userId);
}

function clearTypingForSocket(ws: WebSocket, userId: string) {
  for (const [convId, convMap] of activeTypingByConv.entries()) {
    const entry = convMap.get(userId);
    if (!entry) continue;
    entry.sockets.delete(ws);
    if (entry.sockets.size === 0) {
      clearTimeout(entry.timer);
      convMap.delete(userId);
      if (convMap.size === 0) {
        activeTypingByConv.delete(convId);
      }
      broadcastToConversation(convId, 'typing:stop', { conversationId: convId, userId }, userId);
    }
  }
}

function syncActiveTypingToSocket(ws: WebSocket, userId: string) {
  if (ws.readyState !== WebSocket.OPEN || activeTypingByConv.size === 0) return;
  const userConvs = db
    .prepare('SELECT conversation_id FROM conversation_members WHERE user_id = ?')
    .all(userId) as Array<{ conversation_id: string }>;
  for (const row of userConvs) {
    const convMap = activeTypingByConv.get(row.conversation_id);
    if (!convMap) continue;
    for (const typerId of convMap.keys()) {
      if (typerId !== userId) {
        ws.send(JSON.stringify({ event: 'typing:start', payload: { conversationId: row.conversation_id, userId: typerId } }));
      }
    }
  }
}

function createNotification(userId: string, type: string, title: string, body: string, referenceId?: string) {
  const settings = formatSettings(userId);
  const allowed =
    (type === 'message' && settings.notifyMessages) ||
    (type === 'voice' && settings.notifyVoice) ||
    ((type === 'incoming_call' || type === 'missed_call') && settings.notifyCalls) ||
    (type === 'reaction' && settings.notifyReactions) ||
    ((type === 'community_invite' ||
      type === 'community_member' ||
      type === 'circle_invite' ||
      type === 'circle_member' ||
      type === 'live_invite' ||
      type === 'live_started' ||
      type === 'live_scheduled') &&
      settings.notifyCommunities) ||
    ((type === 'connection_request' || type === 'connection_accepted') &&
      (settings.notifyCommunities || settings.notifyMessages));

  if (!allowed) return;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO notifications (id, user_id, type, title, body, reference_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)'
  ).run(id, userId, type, title, body, referenceId || null, createdAt);

  sendToUser(userId, 'notification:new', {
    id,
    userId,
    type,
    title,
    body,
    referenceId: referenceId || null,
    isRead: false,
    createdAt,
  });
}

// =============================================================================
// AUTHENTICATION ROUTES
// =============================================================================

function getSupabaseConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://igcjemnfrtrpieiwknhm.supabase.co').replace(/\/+$/, '');
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnY2plbW5mcnRycGllaXdrbmhtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDEyNDk3NDgsImV4cCI6MjA1Njg5NTc0OH0.dummy';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnY2plbW5mcnRycGllaXdrbmhtIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdQiOjE3NDEyNDk3NDgsImV4cCI6MjA1Njg5NTc0OH0.dummy';
  return {
    configured: Boolean(supabaseUrl && supabaseAnonKey),
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceKey,
  };
}

function isUsableAvatarUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/')) {
    return Boolean(resolveSafeUploadPath(trimmed) || hasStoredFileBackup(trimmed));
  }
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:image/');
}

async function resolveSupabaseUserAvatar(
  userId: string
): Promise<{ avatarUrl: string | null; storagePath: string | null }> {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return { avatarUrl: null, storagePath: null };
  const restKey = cfg.supabaseServiceKey || cfg.supabaseAnonKey;

  if (restKey) {
    try {
      let profileRes = await fetch(
        `${cfg.supabaseUrl}/rest/v1/profiles?select=avatar_url,avatar_storage_path&id=eq.${encodeURIComponent(userId)}&limit=1`,
        {
          headers: {
            apikey: restKey,
            Authorization: `Bearer ${restKey}`,
          },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (profileRes.status === 400) {
        profileRes = await fetch(
          `${cfg.supabaseUrl}/rest/v1/profiles?select=avatar_url&id=eq.${encodeURIComponent(userId)}&limit=1`,
          {
            headers: {
              apikey: restKey,
              Authorization: `Bearer ${restKey}`,
            },
            signal: AbortSignal.timeout(4000),
          }
        );
      }
      if (profileRes.ok) {
        const rows = (await profileRes.json()) as Array<{
          avatar_url?: string | null;
          avatar_storage_path?: string | null;
        }>;
        const row = rows[0];
        const publicFromStorage = buildPermanentAvatarPublicUrl(row?.avatar_storage_path);
        if (publicFromStorage) {
          return { avatarUrl: publicFromStorage, storagePath: row?.avatar_storage_path || null };
        }
        if (isUsableAvatarUrl(row?.avatar_url)) {
          return { avatarUrl: row.avatar_url.trim(), storagePath: row?.avatar_storage_path || null };
        }
        if (row?.avatar_storage_path) {
          const rawUrl = String((row as Record<string, any>).avatar_url || '').trim() || null;
          return { avatarUrl: rawUrl, storagePath: row.avatar_storage_path };
        }
      }
    } catch {
      // ignore if public.profiles table is unavailable
    }
  }

  if (cfg.supabaseServiceKey) {
    try {
      const authRes = await fetch(`${cfg.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        headers: {
          apikey: cfg.supabaseServiceKey,
          Authorization: `Bearer ${cfg.supabaseServiceKey}`,
        },
        signal: AbortSignal.timeout(4000),
      });
      if (authRes.ok) {
        const sbUser = (await authRes.json()) as { user_metadata?: Record<string, any> };
        const metaUrl = sbUser.user_metadata?.avatar_url || sbUser.user_metadata?.picture;
        if (isUsableAvatarUrl(metaUrl)) {
          return { avatarUrl: metaUrl.trim(), storagePath: null };
        }
      }
    } catch {
      // ignore if admin auth lookup fails
    }
  }

  return { avatarUrl: null, storagePath: null };
}

async function syncProfileAvatarFromSupabase(
  userId: string,
  profileRow: Record<string, any>
): Promise<Record<string, any>> {
  const localPublicFromPath = buildPermanentAvatarPublicUrl(profileRow.avatar_storage_path);
  if (localPublicFromPath && profileRow.avatar_url !== localPublicFromPath) {
    db.prepare('UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE id = ?').run(
      localPublicFromPath,
      new Date().toISOString(),
      userId
    );
    return { ...profileRow, avatar_url: localPublicFromPath };
  }
  if (isUsableAvatarUrl(profileRow.avatar_url)) {
    return profileRow;
  }
  const remote = await resolveSupabaseUserAvatar(userId);
  if (!remote.avatarUrl && !remote.storagePath) return profileRow;
  const nextAvatar = remote.avatarUrl || profileRow.avatar_url || null;
  const nextStoragePath = remote.storagePath || profileRow.avatar_storage_path || null;
  db.prepare('UPDATE profiles SET avatar_url = ?, avatar_storage_path = ?, updated_at = ? WHERE id = ?').run(
    nextAvatar,
    nextStoragePath,
    new Date().toISOString(),
    userId
  );
  return { ...profileRow, avatar_url: nextAvatar, avatar_storage_path: nextStoragePath };
}

async function isUsernameTakenEverywhere(cleanUsername: string, excludeUserId?: string): Promise<boolean> {
  const lower = cleanUsername.toLowerCase();
  const localHit = excludeUserId
    ? db.prepare('SELECT id FROM profiles WHERE username_lower = ? AND id != ?').get(lower, excludeUserId)
    : db.prepare('SELECT id FROM profiles WHERE username_lower = ?').get(lower);
  if (localHit) return true;

  const { supabaseUrl, supabaseAnonKey, supabaseServiceKey } = getSupabaseConfig();
  const restKey = supabaseServiceKey || supabaseAnonKey;
  if (supabaseUrl && restKey) {
    try {
      const url = `${supabaseUrl}/rest/v1/profiles?select=id,username&username=ilike.${encodeURIComponent(lower)}&limit=25`;
      const resp = await fetch(url, {
        headers: {
          apikey: restKey,
          Authorization: `Bearer ${restKey}`,
        },
      });
      if (resp.ok) {
        const rows = (await resp.json()) as Array<{ id: string; username?: string }>;
        const match = rows.find(
          (r) => String(r.username || '').toLowerCase() === lower && (!excludeUserId || r.id !== excludeUserId)
        );
        if (match) return true;
      }
    } catch {
      // Fallback to local uniqueness check when remote REST table isn't reachable
    }
  }
  return false;
}

async function saveBase64AvatarDurably(
  dataUrl: string,
  userId: string
): Promise<{ avatarUrl: string; storagePath: string | null } | null> {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const ext = match[1] === 'png' ? '.png' : match[1] === 'webp' ? '.webp' : '.jpg';
  const mimeType = match[1] === 'png' ? 'image/png' : match[1] === 'webp' ? 'image/webp' : 'image/jpeg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
    throw new Error('La photo de profil doit faire moins de 2 Mo.');
  }
  const fileName = `${crypto.randomUUID()}${ext}`;
  const resolved = path.resolve(uploadsDir, fileName);
  if (!resolved.startsWith(uploadsDir + path.sep)) {
    throw new Error('Chemin de fichier invalide.');
  }
  fs.writeFileSync(resolved, buf);

  const remote = await uploadBufferToSupabaseAvatar({
    buffer: buf,
    savedFileName: fileName,
    mimeType,
    userId,
  });

  persistStoredFileBackup({
    fileName,
    buffer: buf,
    mimeType,
    bucket: 'avatars',
    storagePath: remote.storagePath || `avatars/${userId}/${fileName}`,
    ownerId: userId,
  });

  return {
    avatarUrl: remote.publicUrl || `/uploads/${fileName}`,
    storagePath: remote.storagePath || `avatars/${userId}/${fileName}`,
  };
}

function calculateAgeFromIso(birthDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  return age;
}

function getPublicAppOrigin(req?: express.Request): string | null {
  const candidates: string[] = [];
  if (process.env.APP_URL) {
    candidates.push(process.env.APP_URL);
  }
  if (req) {
    const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const xfHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    if (xfHost) {
      candidates.push(`${xfProto || req.protocol || 'https'}://${xfHost}`);
    }
  }
  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase();
      if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '0.0.0.0') {
        return parsed.origin;
      }
    } catch {
      // ignore invalid URL candidates
    }
  }
  return null;
}

app.get('/api/auth/google-status', (req, res) => {
  const cfg = getSupabaseConfig();
  res.json({
    configured: cfg.configured,
    supabaseUrl: cfg.supabaseUrl || null,
    supabaseAnonKey: cfg.supabaseAnonKey || null,
    appUrl: getPublicAppOrigin(req),
  });
});

app.get('/api/auth/supabase-config', (req, res) => {
  const cfg = getSupabaseConfig();
  res.json({
    configured: cfg.configured,
    supabaseUrl: cfg.supabaseUrl || null,
    supabaseAnonKey: cfg.supabaseAnonKey || null,
    appUrl: getPublicAppOrigin(req),
    backendMailerAvailable: Boolean(cfg.configured && cfg.supabaseServiceKey && hasBackendEmailTransport()),
  });
});

app.get('/api/auth/check-username', async (req, res) => {
  try {
    const raw = String(req.query.username || '').trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(raw)) {
      return res.json({
        valid: false,
        available: false,
        error: 'Utilisez 3 à 30 caractères : lettres, chiffres et underscore (_).',
      });
    }
    const taken = await isUsernameTakenEverywhere(raw);
    return res.json({
      valid: true,
      available: !taken,
      username: raw,
      error: taken ? 'Cet identifiant BLOU est déjà utilisé.' : undefined,
    });
  } catch (err: any) {
    res.status(500).json({ valid: false, available: false, error: err.message || 'Vérification impossible.' });
  }
});

app.get('/api/auth/check-email', async (req, res) => {
  try {
    const cleanEmail = String(req.query.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.json({ valid: false, available: false, error: 'Format d’adresse email invalide.' });
    }
    const localExisting = db.prepare('SELECT id, email_verified FROM users WHERE email = ?').get(cleanEmail) as
      | { id: string; email_verified: number }
      | undefined;
    const localProfileExisting = db
      .prepare('SELECT id FROM profiles WHERE LOWER(email) = ?')
      .get(cleanEmail) as { id: string } | undefined;
    if (localExisting || localProfileExisting) {
      return res.json({
        valid: true,
        available: false,
        error: 'Cette adresse email est déjà associée à un compte BLOU.',
      });
    }

    const { supabaseUrl, supabaseAnonKey, supabaseServiceKey } = getSupabaseConfig();
    const restKey = supabaseServiceKey || supabaseAnonKey;
    if (supabaseUrl && restKey) {
      try {
        const resp = await fetch(
          `${supabaseUrl}/rest/v1/profiles?select=id&email=ilike.${encodeURIComponent(cleanEmail)}&limit=1`,
          {
            headers: {
              apikey: restKey,
              Authorization: `Bearer ${restKey}`,
            },
          }
        );
        if (resp.ok) {
          const rows = (await resp.json()) as Array<{ id: string }>;
          if (rows.length > 0) {
            return res.json({
              valid: true,
              available: false,
              error: 'Cette adresse email est déjà associée à un compte BLOU.',
            });
          }
        }
      } catch {
        // ignore if profiles table not initialized remotely
      }
    }

    if (supabaseUrl && supabaseServiceKey) {
      try {
        const adminResp = await fetch(
          `${supabaseUrl}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(cleanEmail)}`,
          {
            headers: {
              apikey: supabaseServiceKey,
              Authorization: `Bearer ${supabaseServiceKey}`,
            },
          }
        );
        if (adminResp.ok) {
          const adminData = (await adminResp.json()) as {
            users?: Array<{ email?: string; email_confirmed_at?: string | null; confirmed_at?: string | null }>;
          };
          const confirmedMatch = (adminData.users || []).find(
            (u) =>
              String(u.email || '').trim().toLowerCase() === cleanEmail &&
              Boolean(u.email_confirmed_at || u.confirmed_at)
          );
          if (confirmedMatch) {
            return res.json({
              valid: true,
              available: false,
              error: 'Cette adresse email est déjà associée à un compte BLOU.',
            });
          }
        }
      } catch {
        // ignore admin lookup failure
      }
    }

    return res.json({ valid: true, available: true });
  } catch (err: any) {
    res.status(500).json({ valid: false, available: false, error: err.message || 'Vérification email impossible.' });
  }
});

app.post('/api/auth/register', (req, res) => {
  try {
    const { firstName, lastName, email, password, confirmPassword, username, countryCode, city, phone } = req.body || {};
    if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !password || !username?.trim()) {
      return res.status(400).json({ error: 'Tous les champs obligatoires doivent être renseignés.' });
    }
    const pwdValidation = validatePasswordRequirements(password);
    if (!pwdValidation.isValid) {
      return res.status(400).json({ error: pwdValidation.error || 'Mot de passe non conforme aux exigences de sécurité.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Les deux mots de passe ne correspondent pas.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Adresse email invalide.' });
    }

    const cleanUsername = String(username).trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(cleanUsername)) {
      return res.status(400).json({ error: "Le nom d'utilisateur BLOU doit contenir 3 à 30 caractères alphanumériques." });
    }

    const existingEmail = db.prepare('SELECT id, email_verified FROM users WHERE email = ?').get(cleanEmail) as
      | { id: string; email_verified: number }
      | undefined;
    if (existingEmail) {
      return res.status(409).json({ error: 'Cette adresse email est déjà associée à un compte BLOU.' });
    }

    const existingUser = db
      .prepare('SELECT id FROM profiles WHERE username_lower = ?')
      .get(cleanUsername.toLowerCase());
    if (existingUser) {
      return res.status(409).json({ error: "Ce nom d'utilisateur BLOU est déjà pris." });
    }

    const userId = crypto.randomUUID();
    const { hash, salt } = hashPassword(password);
    const code = generateSixDigitCode();
    const codeHash = hashToken(code);
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    db.prepare(
      `INSERT INTO users (id, email, password_hash, password_salt, email_verified, verification_code_hash, verification_expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(userId, cleanEmail, hash, salt, codeHash, expiresAt, now);

    const blouId = generateUniqueBlouId();
    db.prepare(
      `INSERT INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, phone, country_code, city, bio, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
    ).run(
      userId,
      String(firstName).trim(),
      String(lastName).trim(),
      cleanUsername,
      cleanUsername.toLowerCase(),
      blouId,
      cleanEmail,
      phone ? String(phone).trim() : null,
      (countryCode || 'CD').toUpperCase().slice(0, 2),
      city ? String(city).trim() : '',
      now,
      now
    );

    db.prepare('INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)').run(userId, now);

    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    res.status(201).json({
      requiresVerification: true,
      email: cleanEmail,
      emailSent: smtpConfigured,
      ...(smtpConfigured ? {} : { previewCode: code }),
      message: smtpConfigured
        ? 'Un code de vérification à 6 chiffres a été envoyé à votre adresse email.'
        : 'Compte créé en attente d’activation. Saisissez le code de vérification à 6 chiffres délivré par le serveur.',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur lors de la création du compte.' });
  }
});

app.post('/api/auth/verify-email', (req, res) => {
  try {
    const { email, code, deviceName, platform } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    if (!cleanEmail || !/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Email et code à 6 chiffres requis.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as Record<string, any> | undefined;
    if (!user) {
      return res.status(404).json({ error: 'Compte introuvable.' });
    }
    if (user.email_verified) {
      return res.status(400).json({ error: 'Ce compte est déjà vérifié.' });
    }
    if (!user.verification_expires_at || new Date(user.verification_expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Le code de vérification a expiré. Demandez un nouveau code.' });
    }
    if (hashToken(cleanCode) !== user.verification_code_hash) {
      return res.status(400).json({ error: 'Code de vérification incorrect.' });
    }

    db.prepare(
      'UPDATE users SET email_verified = 1, verification_code_hash = NULL, verification_expires_at = NULL WHERE id = ?'
    ).run(user.id);

    ensureAuthUserAndProfileInSupabase(user.id).catch(() => {});

    const { token, deviceId } = createSession(user.id, deviceName || 'Navigateur Web', platform || 'Web');
    const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(user.id) as Record<string, any>;

    res.json({
      token,
      deviceId,
      user: { ...formatProfile(profileRow, user.id), emailVerified: true },
      settings: formatSettings(user.id),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur lors de la vérification.' });
  }
});

app.post('/api/auth/resend-code', (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT id, email_verified FROM users WHERE email = ?').get(cleanEmail) as
    | { id: string; email_verified: number }
    | undefined;
  if (!user) return res.status(404).json({ error: 'Compte introuvable.' });
  if (user.email_verified) return res.status(400).json({ error: 'Compte déjà vérifié.' });

  const code = generateSixDigitCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET verification_code_hash = ?, verification_expires_at = ? WHERE id = ?').run(
    hashToken(code),
    expiresAt,
    user.id
  );
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  res.json({
    emailSent: smtpConfigured,
    ...(smtpConfigured ? {} : { previewCode: code }),
  });
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password, deviceName, platform } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Email et mot de passe requis.' });
    }

    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as Record<string, any> | undefined;
    const localPasswordMatches = user ? verifyPassword(password, user.password_hash, user.password_salt) : false;

    if (!localPasswordMatches) {
      const cfg = getSupabaseConfig();
      let supabaseAuthenticated = false;
      if (cfg.configured) {
        try {
          const sbRes = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: {
              apikey: cfg.supabaseAnonKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email: cleanEmail, password }),
          });
          if (sbRes.ok) {
            const sbData = (await sbRes.json()) as {
              user?: {
                id: string;
                email?: string;
                email_confirmed_at?: string | null;
                user_metadata?: Record<string, any>;
              };
            };
            if (sbData.user?.id) {
              supabaseAuthenticated = true;
              if (!user) {
                const now = new Date().toISOString();
                const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
                const meta = sbData.user.user_metadata || {};
                const baseUsername =
                  String(meta.username || cleanEmail.split('@')[0])
                    .replace(/[^a-zA-Z0-9_]/g, '')
                    .slice(0, 24) || 'user';
                let candidate = baseUsername;
                let suffix = 1;
                while (db.prepare('SELECT 1 FROM profiles WHERE username_lower = ?').get(candidate.toLowerCase())) {
                  candidate = `${baseUsername}${suffix++}`;
                }
                db.prepare(
                  'INSERT INTO users (id, email, password_hash, password_salt, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?)'
                ).run(sbData.user.id, cleanEmail, hash, salt, sbData.user.email_confirmed_at ? 1 : 0, now);
                const blouId = generateUniqueBlouId();
                const metaAvatar = meta.avatar_url || meta.picture || null;
                db.prepare(
                  `INSERT INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, country_code, city, birth_date, avatar_url, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                ).run(
                  sbData.user.id,
                  String(meta.first_name || 'Membre'),
                  String(meta.last_name || 'BLOU'),
                  candidate,
                  candidate.toLowerCase(),
                  blouId,
                  cleanEmail,
                  String(meta.country_code || 'CD').slice(0, 2).toUpperCase(),
                  String(meta.city || ''),
                  meta.birth_date || null,
                  isUsableAvatarUrl(metaAvatar) ? metaAvatar : null,
                  now,
                  now
                );
                db.prepare('INSERT OR IGNORE INTO user_settings (user_id, updated_at) VALUES (?, ?)').run(sbData.user.id, now);
                user = db.prepare('SELECT * FROM users WHERE id = ?').get(sbData.user.id) as Record<string, any>;
              } else {
                const metaAvatar = sbData.user.user_metadata?.avatar_url || sbData.user.user_metadata?.picture;
                const curProf = db.prepare('SELECT avatar_url FROM profiles WHERE id = ?').get(user.id) as { avatar_url?: string | null } | undefined;
                if (!isUsableAvatarUrl(curProf?.avatar_url) && isUsableAvatarUrl(metaAvatar)) {
                  db.prepare('UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE id = ?').run(metaAvatar, new Date().toISOString(), user.id);
                }
              }
            }
          }
        } catch {
          // ignore network failures on remote fallback
        }
      }

      if (!supabaseAuthenticated || !user) {
        return res.status(401).json({ error: 'Identifiants incorrects.' });
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Identifiants incorrects.' });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        error: 'Votre adresse email n’est pas encore vérifiée.',
        requiresVerification: true,
        email: cleanEmail,
      });
    }

    const { token, deviceId } = createSession(user.id, deviceName || 'Navigateur Web', platform || 'Web');
    const rawProfileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(user.id) as Record<string, any>;
    const profileRow = await syncProfileAvatarFromSupabase(user.id, rawProfileRow);

    res.json({
      token,
      deviceId,
      user: { ...formatProfile(profileRow, user.id), emailVerified: true },
      settings: formatSettings(user.id),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur de connexion.' });
  }
});

app.post('/api/auth/forgot-password', (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: string } | undefined;
  if (!user) {
    return res.status(404).json({ error: 'Aucun compte associé à cet email.' });
  }
  const code = generateSixDigitCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET reset_code_hash = ?, reset_expires_at = ? WHERE id = ?').run(
    hashToken(code),
    expiresAt,
    user.id
  );
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  res.json({
    emailSent: smtpConfigured,
    ...(smtpConfigured ? {} : { previewCode: code }),
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { email, code, newPassword } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  if (!cleanEmail || !/^\d{6}$/.test(cleanCode) || !newPassword) {
    return res.status(400).json({ error: 'Code à 6 chiffres et nouveau mot de passe requis.' });
  }
  const pwdValidation = validatePasswordRequirements(newPassword);
  if (!pwdValidation.isValid) {
    return res.status(400).json({ error: pwdValidation.error || 'Nouveau mot de passe non conforme.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as Record<string, any> | undefined;
  if (!user || !user.reset_code_hash || hashToken(cleanCode) !== user.reset_code_hash) {
    return res.status(400).json({ error: 'Code de réinitialisation invalide.' });
  }
  if (!user.reset_expires_at || new Date(user.reset_expires_at).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Ce code a expiré.' });
  }

  const { hash, salt } = hashPassword(newPassword);
  db.prepare(
    'UPDATE users SET password_hash = ?, password_salt = ?, reset_code_hash = NULL, reset_expires_at = NULL WHERE id = ?'
  ).run(hash, salt, user.id);

  res.json({ ok: true });
});

app.post('/api/auth/supabase-sync', async (req, res) => {
  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
    const accessToken = String(req.body?.accessToken || '');
    if (!supabaseUrl || !supabaseKey || !accessToken) {
      return res.status(400).json({ error: 'Supabase Auth non configuré ou jeton manquant.' });
    }

    const verifyRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: supabaseKey,
      },
    });
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Jeton Supabase invalide.' });
    }
    const sbUser = (await verifyRes.json()) as { id: string; email?: string; user_metadata?: Record<string, any> };
    const cleanEmail = (sbUser.email || '').toLowerCase();
    if (!cleanEmail) return res.status(400).json({ error: 'Email Google manquant.' });

    let existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as { id: string } | undefined;
    const now = new Date().toISOString();

    if (!existing) {
      const userId = sbUser.id || crypto.randomUUID();
      const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
      const fullName = String(sbUser.user_metadata?.full_name || cleanEmail.split('@')[0]);
      const [firstName, ...rest] = fullName.split(' ');
      const lastName = rest.join(' ') || 'BLOU';
      const baseUsername = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 20) || 'user';
      let candidate = baseUsername;
      let suffix = 1;
      while (db.prepare('SELECT 1 FROM profiles WHERE username_lower = ?').get(candidate.toLowerCase())) {
        candidate = `${baseUsername}${suffix++}`;
      }

      db.prepare(
        'INSERT INTO users (id, email, password_hash, password_salt, email_verified, google_sub, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
      ).run(userId, cleanEmail, hash, salt, sbUser.id, now);

      const blouId = generateUniqueBlouId();
      db.prepare(
        `INSERT INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, country_code, avatar_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'CD', ?, ?, ?)`
      ).run(
        userId,
        firstName || 'Membre',
        lastName,
        candidate,
        candidate.toLowerCase(),
        blouId,
        cleanEmail,
        sbUser.user_metadata?.avatar_url || null,
        now,
        now
      );
      db.prepare('INSERT INTO user_settings (user_id, updated_at) VALUES (?, ?)').run(userId, now);
      existing = { id: userId };
    }

    const { token, deviceId } = createSession(existing.id, 'Google OAuth Web', 'Web');
    let profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(existing.id) as Record<string, any>;
    const sbAvatar = sbUser.user_metadata?.avatar_url || sbUser.user_metadata?.picture;
    if (!isUsableAvatarUrl(profileRow.avatar_url) && isUsableAvatarUrl(sbAvatar)) {
      db.prepare('UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE id = ?').run(sbAvatar, now, existing.id);
      profileRow = { ...profileRow, avatar_url: sbAvatar };
    } else {
      profileRow = await syncProfileAvatarFromSupabase(existing.id, profileRow);
    }
    res.json({
      token,
      deviceId,
      user: { ...formatProfile(profileRow, existing.id), emailVerified: true },
      settings: formatSettings(existing.id),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur OAuth Google.' });
  }
});

app.post('/api/auth/supabase-signup-otp', async (req, res) => {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg.configured) {
      return res.status(400).json({ error: 'Supabase Auth non configuré dans cet environnement.' });
    }
    if (!cfg.supabaseServiceKey || !hasBackendEmailTransport()) {
      return res.status(503).json({
        error: 'Transport email serveur non configuré (SMTP ou RESEND_API_KEY requis).',
      });
    }

    const { email, password, firstName, lastName, birthDate, countryCode, city, username } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanFirst = String(firstName || '').trim();
    const cleanLast = String(lastName || '').trim();
    const cleanCity = String(city || '').trim();
    const cleanCountry = String(countryCode || 'CD').trim().toUpperCase().slice(0, 2);
    const cleanUsername = String(username || '').trim().replace(/^@+/, '');
    const cleanBirthDate = String(birthDate || '').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Adresse email invalide.' });
    }
    const pwdValidation = validatePasswordRequirements(cleanPassword);
    if (!pwdValidation.isValid) {
      return res.status(400).json({ error: pwdValidation.error || 'Mot de passe non conforme aux exigences de sécurité.' });
    }
    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      return res.status(400).json({ error: 'Prénom et nom valides requis.' });
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(cleanUsername)) {
      return res.status(400).json({ error: 'Identifiant BLOU invalide.' });
    }
    const age = calculateAgeFromIso(cleanBirthDate);
    if (age === null || age < 13 || age > 120) {
      return res.status(400).json({ error: 'Vous devez avoir au moins 13 ans pour créer un compte BLOU.' });
    }

    const localEmailExists =
      db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) ||
      db.prepare('SELECT id FROM profiles WHERE LOWER(email) = ?').get(cleanEmail);
    if (localEmailExists) {
      return res.status(409).json({ error: 'Un compte BLOU existe déjà avec cette adresse email.' });
    }
    if (await isUsernameTakenEverywhere(cleanUsername)) {
      return res.status(409).json({ error: 'Cet identifiant BLOU est déjà utilisé.' });
    }

    const metadata = {
      first_name: cleanFirst,
      last_name: cleanLast,
      username: cleanUsername,
      birth_date: cleanBirthDate,
      country_code: cleanCountry,
      city: cleanCity,
    };

    const adminHeaders = {
      apikey: cfg.supabaseServiceKey,
      Authorization: `Bearer ${cfg.supabaseServiceKey}`,
      'Content-Type': 'application/json',
    };

    let emailOtp: string | null = null;
    let createdSupabaseUserId: string | null = null;

    const callSignupGenerateLink = async () => {
      const resLink = await fetch(`${cfg.supabaseUrl}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          type: 'signup',
          email: cleanEmail,
          password: cleanPassword,
          data: metadata,
        }),
      });
      return resLink;
    };

    const genRes = await callSignupGenerateLink();

    if (genRes.ok) {
      const genData = (await genRes.json()) as {
        id?: string;
        email_otp?: string;
        user?: { id?: string };
        properties?: { email_otp?: string };
      };
      emailOtp = genData.email_otp || genData.properties?.email_otp || null;
      createdSupabaseUserId = genData.user?.id || genData.id || null;
    } else {
      const errJson = (await genRes.json().catch(() => ({}))) as { msg?: string; message?: string; error_code?: string };
      const errMsg = String(errJson.msg || errJson.message || '').toLowerCase();

      if (errMsg.includes('already') || errJson.error_code === 'email_exists') {
        const lookupRes = await fetch(
          `${cfg.supabaseUrl}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(cleanEmail)}`,
          { headers: adminHeaders }
        );
        if (lookupRes.ok) {
          const lookupData = (await lookupRes.json()) as {
            users?: Array<{
              id: string;
              email?: string;
              email_confirmed_at?: string | null;
              confirmed_at?: string | null;
            }>;
          };
          const matchedUser = (lookupData.users || []).find(
            (u) => String(u.email || '').trim().toLowerCase() === cleanEmail
          );
          if (matchedUser && (matchedUser.email_confirmed_at || matchedUser.confirmed_at)) {
            return res.status(409).json({ error: 'Un compte BLOU existe déjà avec cette adresse email.' });
          }
          if (matchedUser) {
            // Recreate unconfirmed orphan user cleanly so generate_link type 'signup' produces a fresh signup OTP
            await fetch(`${cfg.supabaseUrl}/auth/v1/admin/users/${matchedUser.id}`, {
              method: 'DELETE',
              headers: adminHeaders,
            });
            const retryGenRes = await callSignupGenerateLink();
            if (retryGenRes.ok) {
              const retryData = (await retryGenRes.json()) as {
                id?: string;
                email_otp?: string;
                user?: { id?: string };
                properties?: { email_otp?: string };
              };
              emailOtp = retryData.email_otp || retryData.properties?.email_otp || null;
              createdSupabaseUserId = retryData.user?.id || retryData.id || null;
            }
          }
        }
      } else {
        return res.status(genRes.status >= 400 ? genRes.status : 400).json({
          error: errJson.msg || errJson.message || 'Impossible de préparer l’inscription Supabase.',
        });
      }
    }

    if (!emailOtp || !/^\d{6,10}$/.test(emailOtp)) {
      if (createdSupabaseUserId) {
        await fetch(`${cfg.supabaseUrl}/auth/v1/admin/users/${createdSupabaseUserId}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => {});
      }
      return res.status(502).json({ error: 'Impossible de générer le code OTP Supabase.' });
    }

    try {
      await sendBlouOtpEmail({
        to: cleanEmail,
        code: emailOtp,
        firstName: cleanFirst,
      });
    } catch (mailErr: any) {
      if (createdSupabaseUserId) {
        await fetch(`${cfg.supabaseUrl}/auth/v1/admin/users/${createdSupabaseUserId}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => {});
      }
      return res.status(502).json({
        error: mailErr?.message || 'Impossible d’envoyer le code de vérification par email.',
      });
    }

    res.json({ ok: true, delivery: 'backend', otpType: 'signup', otpLength: emailOtp.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur lors de l’envoi du code OTP par email.' });
  }
});

app.post('/api/auth/supabase-resend-otp', async (req, res) => {
  try {
    const cfg = getSupabaseConfig();
    if (!cfg.configured || !cfg.supabaseServiceKey || !hasBackendEmailTransport()) {
      return res.status(503).json({
        error: 'Transport email serveur non configuré (SMTP ou RESEND_API_KEY requis).',
      });
    }

    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const firstName = String(req.body?.firstName || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Adresse email invalide.' });
    }

    const adminHeaders = {
      apikey: cfg.supabaseServiceKey,
      Authorization: `Bearer ${cfg.supabaseServiceKey}`,
      'Content-Type': 'application/json',
    };

    const lookupRes = await fetch(
      `${cfg.supabaseUrl}/auth/v1/admin/users?page=1&per_page=50&filter=${encodeURIComponent(cleanEmail)}`,
      { headers: adminHeaders }
    );
    if (!lookupRes.ok) {
      return res.status(502).json({ error: 'Impossible de vérifier le compte en attente sur Supabase.' });
    }
    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        id: string;
        email?: string;
        email_confirmed_at?: string | null;
        confirmed_at?: string | null;
      }>;
    };
    const matchedUser = (lookupData.users || []).find(
      (u) => String(u.email || '').trim().toLowerCase() === cleanEmail
    );
    if (!matchedUser) {
      return res.status(404).json({ error: 'Aucune inscription en attente trouvée pour cette adresse email.' });
    }
    if (matchedUser.email_confirmed_at || matchedUser.confirmed_at) {
      return res.status(409).json({ error: 'Cette adresse email est déjà vérifiée.' });
    }

    const magicRes = await fetch(`${cfg.supabaseUrl}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        type: 'magiclink',
        email: cleanEmail,
      }),
    });
    if (!magicRes.ok) {
      return res.status(502).json({ error: 'Impossible de générer un nouveau code OTP Supabase.' });
    }
    const magicData = (await magicRes.json()) as {
      email_otp?: string;
      properties?: { email_otp?: string };
    };
    const emailOtp = magicData.email_otp || magicData.properties?.email_otp || null;
    if (!emailOtp || !/^\d{6,10}$/.test(emailOtp)) {
      return res.status(502).json({ error: 'Code OTP Supabase invalide.' });
    }

    try {
      await sendBlouOtpEmail({
        to: cleanEmail,
        code: emailOtp,
        firstName,
      });
    } catch (mailErr: any) {
      return res.status(502).json({
        error: mailErr?.message || 'Impossible d’envoyer le nouveau code de vérification par email.',
      });
    }

    res.json({ ok: true, delivery: 'backend', otpType: 'email', otpLength: emailOtp.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Impossible de renvoyer le code OTP.' });
  }
});

app.post('/api/auth/supabase-complete-signup', async (req, res) => {
  try {
    const cfg = getSupabaseConfig();
    const {
      accessToken,
      firstName,
      lastName,
      birthDate,
      countryCode,
      city,
      username,
      avatarDataUrl,
      avatarUrl,
      deviceName,
      platform,
    } = req.body || {};

    if (!cfg.configured || !accessToken) {
      return res.status(400).json({ error: 'Session Supabase Auth manquante ou non configurée.' });
    }

    const verifyRes = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${String(accessToken)}`,
        apikey: cfg.supabaseAnonKey,
      },
    });
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Jeton Supabase Auth invalide ou expiré.' });
    }

    const sbUser = (await verifyRes.json()) as {
      id: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
    };

    const cleanEmail = String(sbUser.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Adresse email absente de la session Supabase.' });
    }
    if (!sbUser.email_confirmed_at && !sbUser.confirmed_at) {
      return res.status(403).json({ error: 'Veuillez d’abord confirmer votre adresse email via le code reçu.' });
    }

    const cleanFirst = String(firstName || '').trim();
    const cleanLast = String(lastName || '').trim();
    const cleanCity = String(city || '').trim();
    const cleanCountry = String(countryCode || 'CD').trim().toUpperCase().slice(0, 2);
    const cleanUsername = String(username || '').trim().replace(/^@+/, '');
    const cleanBirthDate = String(birthDate || '').trim();

    if (cleanFirst.length < 2 || cleanLast.length < 2) {
      return res.status(400).json({ error: 'Prénom et nom valides requis.' });
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(cleanUsername)) {
      return res.status(400).json({ error: 'Identifiant BLOU invalide (3 à 30 caractères : lettres, chiffres et _).' });
    }
    const age = calculateAgeFromIso(cleanBirthDate);
    if (age === null || age < 13 || age > 120) {
      return res.status(400).json({ error: 'Vous devez avoir au moins 13 ans pour créer un compte BLOU.' });
    }

    const userId = sbUser.id;
    const usernameTaken = await isUsernameTakenEverywhere(cleanUsername, userId);
    if (usernameTaken) {
      return res.status(409).json({ error: 'Cet identifiant BLOU vient d’être réservé. Choisissez-en un autre.' });
    }

    let finalAvatarUrl: string | null = null;
    let finalAvatarStoragePath: string | null = null;
    if (typeof avatarUrl === 'string' && /^https?:\/\//i.test(avatarUrl)) {
      finalAvatarUrl = avatarUrl;
    } else if (typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/')) {
      const savedAvatar = await saveBase64AvatarDurably(avatarDataUrl, userId);
      if (savedAvatar) {
        finalAvatarUrl = savedAvatar.avatarUrl;
        finalAvatarStoragePath = savedAvatar.storagePath;
      }
    }

    const now = new Date().toISOString();

    let hadExistingLocalUser = false;
    db.exec('BEGIN IMMEDIATE');
    try {
      const existingByEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail) as
        | { id: string }
        | undefined;
      if (existingByEmail && existingByEmail.id !== userId) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Cette adresse email est déjà utilisée par un autre compte.' });
      }

      const existingProfileByEmail = db
        .prepare('SELECT id FROM profiles WHERE LOWER(email) = ? AND id != ?')
        .get(cleanEmail, userId) as { id: string } | undefined;
      if (existingProfileByEmail) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Un profil BLOU existe déjà pour cette adresse email.' });
      }

      const existingProfileByUsername = db
        .prepare('SELECT id FROM profiles WHERE username_lower = ? AND id != ?')
        .get(cleanUsername.toLowerCase(), userId) as { id: string } | undefined;
      if (existingProfileByUsername) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Cet identifiant BLOU vient d’être réservé. Choisissez-en un autre.' });
      }

      const existingUser = db.prepare('SELECT id FROM users WHERE id = ?').get(userId) as { id: string } | undefined;
      hadExistingLocalUser = Boolean(existingUser);
      if (!existingUser) {
        const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
        db.prepare(
          'INSERT INTO users (id, email, password_hash, password_salt, email_verified, google_sub, created_at) VALUES (?, ?, ?, ?, 1, NULL, ?)'
        ).run(userId, cleanEmail, hash, salt, now);
      } else {
        db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(userId);
      }

      const existingProfile = db.prepare('SELECT id, avatar_url, avatar_storage_path, blou_id FROM profiles WHERE id = ?').get(userId) as
        | { id: string; avatar_url: string | null; avatar_storage_path?: string | null; blou_id?: string | null }
        | undefined;
      const assignedBlouId = existingProfile?.blou_id || generateUniqueBlouId();
      if (!existingProfile) {
        db.prepare(
          `INSERT INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, country_code, city, birth_date, bio, avatar_url, avatar_storage_path, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`
        ).run(
          userId,
          cleanFirst,
          cleanLast,
          cleanUsername,
          cleanUsername.toLowerCase(),
          assignedBlouId,
          cleanEmail,
          cleanCountry,
          cleanCity,
          cleanBirthDate,
          finalAvatarUrl,
          finalAvatarStoragePath,
          now,
          now
        );
      } else {
        db.prepare(
          `UPDATE profiles SET first_name = ?, last_name = ?, username = ?, username_lower = ?, blou_id = COALESCE(NULLIF(blou_id, ''), ?), country_code = ?, city = ?, birth_date = ?, avatar_url = COALESCE(?, avatar_url), avatar_storage_path = COALESCE(?, avatar_storage_path), updated_at = ?
           WHERE id = ?`
        ).run(
          cleanFirst,
          cleanLast,
          cleanUsername,
          cleanUsername.toLowerCase(),
          assignedBlouId,
          cleanCountry,
          cleanCity,
          cleanBirthDate,
          finalAvatarUrl,
          finalAvatarStoragePath,
          now,
          userId
        );
      }

      db.prepare('INSERT OR IGNORE INTO user_settings (user_id, updated_at) VALUES (?, ?)').run(userId, now);
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    // Sync profile & settings to Supabase public tables (idempotent upsert by id, preventing duplicates)
    const supabaseAuthHeader = cfg.supabaseServiceKey || String(accessToken);
    const supabaseApiKey = cfg.supabaseServiceKey || cfg.supabaseAnonKey;
    try {
      const localProfile = db.prepare('SELECT blou_id FROM profiles WHERE id = ?').get(userId) as { blou_id?: string } | undefined;
      const profileUpsertRes = await fetch(`${cfg.supabaseUrl}/rest/v1/profiles?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: supabaseApiKey,
          Authorization: `Bearer ${supabaseAuthHeader}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          id: userId,
          first_name: cleanFirst,
          last_name: cleanLast,
          username: cleanUsername,
          ...(localProfile?.blou_id ? { blou_id: localProfile.blou_id } : {}),
          email: cleanEmail,
          country_code: cleanCountry,
          city: cleanCity,
          birth_date: cleanBirthDate,
          avatar_url: finalAvatarUrl,
          ...(finalAvatarStoragePath ? { avatar_storage_path: finalAvatarStoragePath } : {}),
          updated_at: now,
        }),
      });

      if (profileUpsertRes.status === 409) {
        if (!hadExistingLocalUser) {
          db.prepare('DELETE FROM users WHERE id = ?').run(userId);
        }
        return res.status(409).json({ error: 'Cet identifiant BLOU vient d’être réservé. Choisissez-en un autre.' });
      }

      await fetch(`${cfg.supabaseUrl}/rest/v1/user_settings?on_conflict=user_id`, {
        method: 'POST',
        headers: {
          apikey: supabaseApiKey,
          Authorization: `Bearer ${supabaseAuthHeader}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          user_id: userId,
          updated_at: now,
        }),
      });
    } catch {
      // Non-fatal if remote REST tables have not been run yet; Auth user is confirmed
    }

    const { token, deviceId } = createSession(
      userId,
      String(deviceName || 'Navigateur Web').slice(0, 120),
      String(platform || 'Web').slice(0, 60)
    );
    const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId) as Record<string, any>;
    res.status(201).json({
      token,
      deviceId,
      user: { ...formatProfile(profileRow, userId), emailVerified: true },
      settings: formatSettings(userId),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Impossible de finaliser le compte BLOU.' });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthRequest, res) => {
  const token = req.headers.authorization!.slice('Bearer '.length).trim();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  if (req.deviceId) {
    db.prepare('DELETE FROM user_devices WHERE id = ?').run(req.deviceId);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const rawProfile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any> | undefined;
  if (!rawProfile) return res.status(404).json({ error: 'Profil introuvable.' });
  const profile = await syncProfileAvatarFromSupabase(req.userId!, rawProfile);
  res.json({
    user: { ...formatProfile(profile, req.userId!), emailVerified: true },
    settings: formatSettings(req.userId!),
    deviceId: req.deviceId,
  });
});

// =============================================================================
// PROFILE, BLOU ID & INTERNATIONAL SEARCH
// =============================================================================

app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { firstName, lastName, username, countryCode, city, bio, phone, avatarUrl, avatarStoragePath } = req.body || {};
    const current = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;

    let nextUsername = current.username;
    if (username && String(username).trim()) {
      const cleaned = String(username).trim().replace(/^@+/, '');
      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(cleaned)) {
        return res.status(400).json({ error: 'Format username invalide (3-30 caractères).' });
      }
      const conflict = db
        .prepare('SELECT id FROM profiles WHERE username_lower = ? AND id != ?')
        .get(cleaned.toLowerCase(), req.userId!);
      if (conflict) {
        return res.status(409).json({ error: "Ce nom d'utilisateur BLOU est déjà utilisé." });
      }
      nextUsername = cleaned;
    }

    const now = new Date().toISOString();
    const nextFirst = firstName !== undefined ? String(firstName).trim() : current.first_name;
    const nextLast = lastName !== undefined ? String(lastName).trim() : current.last_name;
    const nextCountry = countryCode ? String(countryCode).toUpperCase().slice(0, 2) : current.country_code;
    const nextCity = city !== undefined ? String(city).trim() : current.city;
    const nextBio = bio !== undefined ? String(bio).trim().slice(0, 300) : current.bio;
    const nextPhone = phone !== undefined ? (phone ? String(phone).trim() : null) : current.phone;

    let nextAvatar = current.avatar_url;
    let nextAvatarStoragePath = current.avatar_storage_path || null;

    if (avatarStoragePath !== undefined) {
      nextAvatarStoragePath = avatarStoragePath ? String(avatarStoragePath).trim() : null;
    }

    if (avatarUrl === null) {
      nextAvatar = null;
      nextAvatarStoragePath = null;
    } else if (typeof avatarUrl === 'string' && avatarUrl.trim()) {
      const trimmedAvatar = avatarUrl.trim();
      if (trimmedAvatar.startsWith('/uploads/')) {
        const backup = getStoredFileBackup(path.basename(trimmedAvatar));
        if (backup?.storagePath && !nextAvatarStoragePath) {
          nextAvatarStoragePath = backup.storagePath;
        }
        nextAvatar = buildPermanentAvatarPublicUrl(nextAvatarStoragePath) || trimmedAvatar;
      } else {
        nextAvatar = trimmedAvatar;
      }
    }

    db.prepare(
      `UPDATE profiles SET first_name = ?, last_name = ?, username = ?, username_lower = ?, country_code = ?, city = ?, bio = ?, phone = ?, avatar_url = ?, avatar_storage_path = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextFirst,
      nextLast,
      nextUsername,
      nextUsername.toLowerCase(),
      nextCountry,
      nextCity,
      nextBio,
      nextPhone,
      nextAvatar,
      nextAvatarStoragePath,
      now,
      req.userId!
    );

    await ensureAuthUserAndProfileInSupabase(req.userId!).catch(() => {});

    const updated = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;
    res.json({ user: { ...formatProfile(updated, req.userId!), emailVerified: true } });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Impossible de mettre à jour le profil.' });
  }
});

app.get('/api/users/search', requireAuth, async (req: AuthRequest, res) => {
  const raw = String(req.query.q || '').trim();
  const page = Math.max(Number.parseInt(String(req.query.page || '1'), 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || '15'), 10) || 15, 1), 30);
  if (!raw) {
    return res.json({ users: [], page, limit, total: 0, hasMore: false });
  }

  const clean = raw.replace(/^@+/, '').toLowerCase();
  const cleanUpper = raw.replace(/^@+/, '').toUpperCase();
  const likeTerm = `%${clean}%`;
  const likeUpper = `%${cleanUpper}%`;

  const localRows = db
    .prepare(
      `SELECT p.* FROM profiles p
       JOIN users u ON u.id = p.id
       LEFT JOIN user_settings s ON s.user_id = p.id
       WHERE u.email_verified = 1
         AND p.id != ?
         AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE (b.blocker_id = ? AND b.blocked_id = p.id) OR (b.blocker_id = p.id AND b.blocked_id = ?))
         AND (
           p.username_lower LIKE ?
           OR LOWER(p.first_name || ' ' || p.last_name) LIKE ?
           OR UPPER(COALESCE(p.blou_id, '')) = ?
           OR UPPER(COALESCE(p.blou_id, '')) LIKE ?
           OR LOWER(p.id) = ?
           OR (COALESCE(s.privacy_phone_search, 0) = 1 AND p.phone IS NOT NULL AND LOWER(p.phone) LIKE ?)
         )
       ORDER BY (UPPER(COALESCE(p.blou_id, '')) = ?) DESC, (p.username_lower = ?) DESC, (LOWER(p.id) = ?) DESC, p.first_name ASC
       LIMIT 100`
    )
    .all(
      req.userId!,
      req.userId!,
      req.userId!,
      likeTerm,
      likeTerm,
      cleanUpper,
      likeUpper,
      clean,
      likeTerm,
      cleanUpper,
      clean,
      clean
    ) as Record<string, any>[];

  const mergedMap = new Map<string, Record<string, any>>();
  for (const row of localRows) {
    mergedMap.set(row.id, row);
  }

  // Merge remote Supabase profiles when Supabase is configured (never selecting private phone/email columns)
  const cfg = getSupabaseConfig();
  const restKey = cfg.supabaseServiceKey || cfg.supabaseAnonKey;
  if (cfg.configured && restKey) {
    try {
      const safeClean = clean.replace(/[,()*]/g, '');
      const safeUpper = cleanUpper.replace(/[,()*]/g, '');
      if (safeClean) {
        const isUuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeClean);
        const orFilters = [
          `username.ilike.*${safeClean}*`,
          `first_name.ilike.*${safeClean}*`,
          `last_name.ilike.*${safeClean}*`,
          `blou_id.ilike.*${safeUpper}*`,
        ];
        if (isUuidLike) orFilters.push(`id.eq.${safeClean}`);

        const sbUrl = `${cfg.supabaseUrl}/rest/v1/profiles?select=id,first_name,last_name,username,blou_id,country_code,city,bio,avatar_url,is_online,last_seen_at,created_at,updated_at&or=(${encodeURIComponent(orFilters.join(','))})&id=neq.${encodeURIComponent(req.userId!)}&limit=60`;
        const sbRes = await fetch(sbUrl, {
          headers: {
            apikey: restKey,
            Authorization: `Bearer ${restKey}`,
          },
        });
        if (sbRes.ok) {
          const sbRows = (await sbRes.json()) as Array<Record<string, any>>;
          for (const sr of sbRows) {
            if (!sr.id || sr.id === req.userId!) continue;
            if (isBlockedBetween(req.userId!, sr.id)) continue;
            if (!mergedMap.has(sr.id)) {
              const assignedBlouId = sr.blou_id || generateUniqueBlouId();
              db.prepare(
                `INSERT OR IGNORE INTO users (id, email, password_hash, password_salt, email_verified, created_at)
                 VALUES (?, ?, 'supabase-managed', 'supabase-managed', 1, ?)`
              ).run(sr.id, `${sr.id}@supabase.blou.local`, sr.created_at || new Date().toISOString());

              db.prepare(
                `INSERT OR IGNORE INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, country_code, city, bio, avatar_url, is_online, last_seen_at, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                sr.id,
                sr.first_name || '',
                sr.last_name || '',
                sr.username || 'blou',
                String(sr.username || 'blou').toLowerCase(),
                assignedBlouId,
                '',
                sr.country_code || 'CD',
                sr.city || '',
                sr.bio || '',
                sr.avatar_url || null,
                sr.is_online ? 1 : 0,
                sr.last_seen_at || null,
                sr.created_at || new Date().toISOString(),
                sr.updated_at || new Date().toISOString()
              );

              mergedMap.set(sr.id, { ...sr, blou_id: assignedBlouId });
            }
          }
        }
      }
    } catch {
      // Non-fatal fallback to local DB
    }
  }

  const allMatches = Array.from(mergedMap.values()).filter((r) => {
    const fullName = `${r.first_name || ''} ${r.last_name || ''}`.trim().toLowerCase();
    const uname = String(r.username || '').toLowerCase();
    const blouId = String(r.blou_id || '').toUpperCase();
    const uid = String(r.id || '').toLowerCase();
    const phoneMatch = r.phone && String(r.phone).toLowerCase().includes(clean);
    return (
      uname.includes(clean) ||
      fullName.includes(clean) ||
      blouId.includes(cleanUpper) ||
      uid === clean ||
      Boolean(phoneMatch)
    );
  });

  allMatches.sort((a, b) => {
    const aExact =
      String(a.blou_id || '').toUpperCase() === cleanUpper ||
      String(a.username || '').toLowerCase() === clean ||
      String(a.id || '').toLowerCase() === clean
        ? 1
        : 0;
    const bExact =
      String(b.blou_id || '').toUpperCase() === cleanUpper ||
      String(b.username || '').toLowerCase() === clean ||
      String(b.id || '').toLowerCase() === clean
        ? 1
        : 0;
    if (aExact !== bExact) return bExact - aExact;
    return String(a.first_name || '').localeCompare(String(b.first_name || ''));
  });

  const total = allMatches.length;
  const offset = (page - 1) * limit;
  const sliced = allMatches.slice(offset, offset + limit);

  res.json({
    users: sliced.map((r) => enrichUserWithConnection(r, req.userId!)),
    page,
    limit,
    total,
    hasMore: offset + sliced.length < total,
  });
});

app.get('/api/users/by-username/:username', requireAuth, async (req: AuthRequest, res) => {
  const rawParam = String(req.params.username || '').trim();
  const clean = rawParam.replace(/^@+/, '').toLowerCase();
  const cleanUpper = rawParam.replace(/^@+/, '').toUpperCase();

  let row = db
    .prepare(
      `SELECT p.* FROM profiles p JOIN users u ON u.id = p.id
       WHERE (p.username_lower = ? OR UPPER(COALESCE(p.blou_id, '')) = ? OR LOWER(p.id) = ?) AND u.email_verified = 1`
    )
    .get(clean, cleanUpper, clean) as Record<string, any> | undefined;

  if (!row) {
    const cfg = getSupabaseConfig();
    const restKey = cfg.supabaseServiceKey || cfg.supabaseAnonKey;
    if (cfg.configured && restKey && clean) {
      try {
        const safeClean = clean.replace(/[,()*]/g, '');
        const safeUpper = cleanUpper.replace(/[,()*]/g, '');
        const orFilters = [`username.ilike.${safeClean}`, `blou_id.eq.${safeUpper}`];
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(safeClean)) {
          orFilters.push(`id.eq.${safeClean}`);
        }
        const sbRes = await fetch(
          `${cfg.supabaseUrl}/rest/v1/profiles?select=id,first_name,last_name,username,blou_id,country_code,city,bio,avatar_url,is_online,last_seen_at,created_at,updated_at&or=(${encodeURIComponent(orFilters.join(','))})&limit=1`,
          {
            headers: {
              apikey: restKey,
              Authorization: `Bearer ${restKey}`,
            },
          }
        );
        if (sbRes.ok) {
          const sbRows = (await sbRes.json()) as Array<Record<string, any>>;
          const sr = sbRows[0];
          if (sr?.id) {
            const assignedBlouId = sr.blou_id || generateUniqueBlouId();
            db.prepare(
              `INSERT OR IGNORE INTO users (id, email, password_hash, password_salt, email_verified, created_at)
               VALUES (?, ?, 'supabase-managed', 'supabase-managed', 1, ?)`
            ).run(sr.id, `${sr.id}@supabase.blou.local`, sr.created_at || new Date().toISOString());
            db.prepare(
              `INSERT OR IGNORE INTO profiles (id, first_name, last_name, username, username_lower, blou_id, email, country_code, city, bio, avatar_url, is_online, last_seen_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).run(
              sr.id,
              sr.first_name || '',
              sr.last_name || '',
              sr.username || 'blou',
              String(sr.username || 'blou').toLowerCase(),
              assignedBlouId,
              '',
              sr.country_code || 'CD',
              sr.city || '',
              sr.bio || '',
              sr.avatar_url || null,
              sr.is_online ? 1 : 0,
              sr.last_seen_at || null,
              sr.created_at || new Date().toISOString(),
              sr.updated_at || new Date().toISOString()
            );
            row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(sr.id) as Record<string, any>;
          }
        }
      } catch {
        // fallback 404 below
      }
    }
  }

  if (!row) return res.status(404).json({ error: 'Utilisateur BLOU introuvable.' });
  if (isBlockedBetween(req.userId!, row.id)) {
    return res.status(403).json({ error: 'Profil inaccessible.' });
  }

  res.json({
    user: enrichUserWithConnection(row, req.userId!),
  });
});

app.get('/api/contacts', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare(
      `SELECT p.* FROM user_contacts uc
       JOIN profiles p ON p.id = uc.contact_user_id
       WHERE uc.user_id = ?
       ORDER BY p.first_name ASC`
    )
    .all(req.userId!) as Record<string, any>[];
  res.json({ contacts: rows.map((r) => formatProfile(r, req.userId!)) });
});

app.post('/api/contacts', requireAuth, (req: AuthRequest, res) => {
  const targetId = String(req.body?.contactUserId || '');
  if (!targetId || targetId === req.userId) {
    return res.status(400).json({ error: 'Contact invalide.' });
  }
  const exists = db.prepare('SELECT id FROM profiles WHERE id = ?').get(targetId);
  if (!exists) return res.status(404).json({ error: 'Utilisateur introuvable.' });

  db.prepare(
    'INSERT OR IGNORE INTO user_contacts (id, user_id, contact_user_id, created_at) VALUES (?, ?, ?, ?)'
  ).run(crypto.randomUUID(), req.userId!, targetId, new Date().toISOString());
  res.json({ ok: true });
});

app.delete('/api/contacts/:contactId', requireAuth, (req: AuthRequest, res) => {
  db.prepare('DELETE FROM user_contacts WHERE user_id = ? AND contact_user_id = ?').run(
    req.userId!,
    req.params.contactId
  );
  res.json({ ok: true });
});

// =============================================================================
// SETTINGS, PRIVACY, SECURITY, EXPORT & ACCOUNT DELETION
// =============================================================================

app.patch('/api/settings', requireAuth, (req: AuthRequest, res) => {
  const current = formatSettings(req.userId!);
  const body = req.body || {};
  const now = new Date().toISOString();

  let appLockUpdate = '';
  const extraParams: any[] = [];
  if (body.appLockPin !== undefined) {
    if (body.appLockPin === null || body.appLockPin === '') {
      appLockUpdate = ', app_lock_pin_hash = NULL';
    } else {
      const { hash, salt } = hashPassword(String(body.appLockPin));
      appLockUpdate = ', app_lock_pin_hash = ?';
      extraParams.push(`${salt}:${hash}`);
    }
  }

  db.prepare(
    `UPDATE user_settings SET
      theme = ?, language = ?, privacy_photo = ?, privacy_online = ?,
      privacy_last_seen = ?, privacy_group_add = ?, privacy_contact_me = ?, privacy_phone_search = ?,
      blou_connect_enabled = ?, manual_media_download = ?, image_compression_quality = ?, video_quality = ?,
      notify_messages = ?, notify_voice = ?, notify_calls = ?, notify_reactions = ?, notify_communities = ?,
      biometric_enabled = ?,
      updated_at = ? ${appLockUpdate}
     WHERE user_id = ?`
  ).run(
    body.theme ?? current.theme,
    body.language ?? current.language,
    body.privacyPhoto ?? current.privacyPhoto,
    body.privacyOnline ?? current.privacyOnline,
    body.privacyLastSeen ?? current.privacyLastSeen,
    body.privacyGroupAdd ?? current.privacyGroupAdd,
    body.privacyContactMe ?? current.privacyContactMe,
    body.privacyPhoneSearch !== undefined ? (body.privacyPhoneSearch ? 1 : 0) : current.privacyPhoneSearch ? 1 : 0,
    body.blouConnectEnabled !== undefined ? (body.blouConnectEnabled ? 1 : 0) : current.blouConnectEnabled ? 1 : 0,
    body.manualMediaDownload !== undefined ? (body.manualMediaDownload ? 1 : 0) : current.manualMediaDownload ? 1 : 0,
    body.imageCompressionQuality ?? current.imageCompressionQuality,
    body.videoQuality ?? current.videoQuality,
    body.notifyMessages !== undefined ? (body.notifyMessages ? 1 : 0) : current.notifyMessages ? 1 : 0,
    body.notifyVoice !== undefined ? (body.notifyVoice ? 1 : 0) : current.notifyVoice ? 1 : 0,
    body.notifyCalls !== undefined ? (body.notifyCalls ? 1 : 0) : current.notifyCalls ? 1 : 0,
    body.notifyReactions !== undefined ? (body.notifyReactions ? 1 : 0) : current.notifyReactions ? 1 : 0,
    body.notifyCommunities !== undefined ? (body.notifyCommunities ? 1 : 0) : current.notifyCommunities ? 1 : 0,
    body.biometricEnabled !== undefined ? (body.biometricEnabled ? 1 : 0) : current.biometricEnabled ? 1 : 0,
    now,
    ...extraParams,
    req.userId!
  );

  res.json({ settings: formatSettings(req.userId!) });
});

app.post('/api/settings/verify-pin', requireAuth, (req: AuthRequest, res) => {
  const row = db.prepare('SELECT app_lock_pin_hash FROM user_settings WHERE user_id = ?').get(req.userId!) as
    | { app_lock_pin_hash: string | null }
    | undefined;
  if (!row?.app_lock_pin_hash) return res.json({ valid: true });
  const [salt, storedHash] = row.app_lock_pin_hash.split(':');
  const valid = verifyPassword(String(req.body?.pin || ''), storedHash, salt);
  res.json({ valid });
});

app.get('/api/devices', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT id, device_name, platform, last_active_at, created_at FROM user_devices WHERE user_id = ? ORDER BY last_active_at DESC')
    .all(req.userId!) as Array<Record<string, any>>;
  res.json({
    devices: rows.map((d) => ({
      id: d.id,
      deviceName: d.device_name,
      platform: d.platform,
      lastActiveAt: d.last_active_at,
      createdAt: d.created_at,
      isCurrent: d.id === req.deviceId,
    })),
  });
});

app.delete('/api/devices/:id', requireAuth, (req: AuthRequest, res) => {
  db.prepare('DELETE FROM sessions WHERE device_id = ? AND user_id = ?').run(req.params.id, req.userId!);
  db.prepare('DELETE FROM user_devices WHERE id = ? AND user_id = ?').run(req.params.id, req.userId!);
  res.json({ ok: true });
});

app.get('/api/blocked', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare(
      `SELECT p.* FROM blocked_users b JOIN profiles p ON p.id = b.blocked_id WHERE b.blocker_id = ?`
    )
    .all(req.userId!) as Record<string, any>[];
  res.json({ blocked: rows.map((r) => formatProfile(r, req.userId!)) });
});

app.post('/api/blocked', requireAuth, (req: AuthRequest, res) => {
  const targetId = String(req.body?.userId || '');
  if (!targetId || targetId === req.userId) return res.status(400).json({ error: 'Utilisateur invalide.' });
  db.prepare('INSERT OR IGNORE INTO blocked_users (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
    req.userId!,
    targetId,
    new Date().toISOString()
  );
  res.json({ ok: true });
});

app.delete('/api/blocked/:userId', requireAuth, (req: AuthRequest, res) => {
  db.prepare('DELETE FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?').run(req.userId!, req.params.userId);
  res.json({ ok: true });
});

app.post('/api/reports', requireAuth, (req: AuthRequest, res) => {
  const { reportedUserId, reason, details } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'Motif requis.' });
  db.prepare(
    'INSERT INTO user_reports (id, reporter_id, reported_user_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    req.userId!,
    reportedUserId || null,
    String(reason).trim(),
    details ? String(details).trim() : null,
    new Date().toISOString()
  );
  res.status(201).json({ ok: true });
});

app.get('/api/account/export', requireAuth, (req: AuthRequest, res) => {
  const profile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;
  const settings = formatSettings(req.userId!);
  const contacts = db.prepare('SELECT * FROM user_contacts WHERE user_id = ?').all(req.userId!);
  const messages = db.prepare('SELECT * FROM messages WHERE sender_id = ?').all(req.userId!);
  const circles = db
    .prepare(
      `SELECT c.*, cm.role, cm.joined_at FROM circles c
       JOIN circle_members cm ON cm.circle_id = c.id
       WHERE cm.user_id = ?`
    )
    .all(req.userId!);
  res.json({
    exportedAt: new Date().toISOString(),
    profile: formatProfile(profile, req.userId!),
    settings,
    contacts,
    messagesSentCount: messages.length,
    messages,
    circles,
  });
});

app.delete('/api/account', requireAuth, (req: AuthRequest, res) => {
  db.prepare('DELETE FROM users WHERE id = ?').run(req.userId!);
  res.json({ ok: true });
});

// =============================================================================
// MEDIA UPLOADS
// =============================================================================

app.post('/api/upload', requireAuth, (req: AuthRequest, res) => {
  uploadMiddleware.single('file')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message || 'Échec de réception du fichier.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Aucun fichier reçu.' });
    }
    if (req.file.size <= 0) {
      return res.status(400).json({ error: 'Le fichier reçu est vide.' });
    }

    const rawPurpose = String(req.query.purpose || req.body?.purpose || 'chat').trim().toLowerCase();
    const purpose: UploadPurpose =
      rawPurpose === 'avatar' || rawPurpose === 'live' || rawPurpose === 'circle' ? rawPurpose : 'chat';

    const cleanMime = normalizeMediaMime(req.file.mimetype, req.file.originalname);
    const { storagePath, publicUrl, bucket } = await uploadFileToSupabaseStorage({
      filePath: req.file.path,
      savedFileName: req.file.filename,
      mimeType: cleanMime,
      userId: req.userId!,
      purpose,
    });

    persistStoredFileBackup({
      fileName: req.file.filename,
      filePath: req.file.path,
      mimeType: cleanMime,
      bucket,
      storagePath: storagePath || `${bucket}/${req.userId!}/${req.file.filename}`,
      ownerId: req.userId!,
    });

    return res.status(201).json({
      url: `/uploads/${req.file.filename}`,
      publicUrl,
      fileName: req.file.originalname,
      mimeType: cleanMime,
      sizeBytes: req.file.size,
      storagePath,
    });
  });
});

async function handleServeUpload(req: express.Request, res: express.Response) {
  const safeName = path.basename(String(req.params.fileName || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return res.status(404).end();
  }

  const uploadUrl = `/uploads/${safeName}`;
  const attMeta = db
    .prepare('SELECT mime_type, storage_path FROM attachments WHERE url = ? LIMIT 1')
    .get(uploadUrl) as { mime_type?: string | null; storage_path?: string | null } | undefined;

  const storedBackup = getStoredFileBackup(safeName);
  const contentType = resolveServedMimeType(safeName, attMeta?.mime_type || storedBackup?.mimeType);
  const safePath = resolveSafeUploadPath(safeName);
  if (safePath) {
    return serveFileWithByteRanges(req, res, safePath, contentType);
  }

  // Restore and serve from durable SQLite stored_files backup if ephemeral disk file was cleared
  if (storedBackup) {
    const writePath = buildSafeUploadWritePath(safeName);
    if (writePath) {
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      fs.writeFileSync(writePath, storedBackup.data);
      return serveFileWithByteRanges(req, res, writePath, contentType);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(storedBackup.data.length));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).end(storedBackup.data);
  }

  // Fallback to Supabase Storage when file is not yet cached locally
  let candidateStoragePath = attMeta?.storage_path || null;
  let ownerIdForBackup: string | null = null;
  let bucketForBackup = 'chat-media';

  if (!candidateStoragePath) {
    const profileMeta = db
      .prepare('SELECT id, avatar_storage_path FROM profiles WHERE avatar_url = ? OR avatar_storage_path LIKE ? LIMIT 1')
      .get(uploadUrl, `%/${safeName}`) as { id: string; avatar_storage_path?: string | null } | undefined;
    if (profileMeta) {
      ownerIdForBackup = profileMeta.id;
      bucketForBackup = 'avatars';
      candidateStoragePath = profileMeta.avatar_storage_path || `avatars/${profileMeta.id}/${safeName}`;
    }
  }

  const candidatePaths: string[] = [];
  if (candidateStoragePath && candidateStoragePath.includes('/')) {
    candidatePaths.push(candidateStoragePath);
  }
  if (ownerIdForBackup) {
    candidatePaths.push(`avatars/${ownerIdForBackup}/${safeName}`);
    candidatePaths.push(`chat-media/${ownerIdForBackup}/${safeName}`);
  }

  for (const sp of Array.from(new Set(candidatePaths))) {
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const remoteResp = await fetchFromSupabaseStorage(sp, rangeHeader);
    if (remoteResp) {
      res.status(remoteResp.status);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      const contentRange = remoteResp.headers.get('content-range');
      const contentLength = remoteResp.headers.get('content-length');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);

      if (req.method === 'HEAD') {
        return res.end();
      }
      const buffer = Buffer.from(await remoteResp.arrayBuffer());
      // Cache full responses locally & in durable stored_files backup
      if (remoteResp.status === 200 && !rangeHeader) {
        if (!fs.existsSync(uploadsDir)) {
          fs.mkdirSync(uploadsDir, { recursive: true });
        }
        const writePath = buildSafeUploadWritePath(safeName);
        if (writePath) {
          fs.promises.writeFile(writePath, buffer).catch(() => {});
        }
        persistStoredFileBackup({
          fileName: safeName,
          buffer,
          mimeType: contentType,
          bucket: sp.split('/')[0] || bucketForBackup,
          storagePath: sp,
          ownerId: ownerIdForBackup,
        });
      }
      return res.end(buffer);
    }
  }

  return res.status(404).end();
}

app.head('/uploads/:fileName', handleServeUpload);
app.get('/uploads/:fileName', handleServeUpload);

// =============================================================================
// CONVERSATIONS & REALTIME MESSAGING
// =============================================================================

app.get('/api/conversations', requireAuth, async (req: AuthRequest, res) => {
  await hydrateConversationsFromSupabase(req.userId!).catch(() => {});
  const rows = db
    .prepare(
      `SELECT c.id FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
       WHERE cm.user_id = ?
       ORDER BY c.updated_at DESC
       LIMIT 100`
    )
    .all(req.userId!) as Array<{ id: string }>;

  const conversations = rows
    .map((r) => hydrateConversation(r.id, req.userId!))
    .filter(Boolean);

  res.json({ conversations });
});

app.post('/api/conversations/direct', requireAuth, async (req: AuthRequest, res) => {
  const targetUserId = String(req.body?.targetUserId || '');
  if (!targetUserId || targetUserId === req.userId) {
    return res.status(400).json({ error: 'Destinataire invalide.' });
  }
  const targetProfile = db.prepare('SELECT id FROM profiles WHERE id = ?').get(targetUserId);
  if (!targetProfile) return res.status(404).json({ error: 'Utilisateur introuvable.' });

  if (isBlockedBetween(req.userId!, targetUserId)) {
    return res.status(403).json({ error: 'Impossible de démarrer cette conversation.' });
  }

  const targetSettings = formatSettings(targetUserId);
  if (targetSettings.privacyContactMe === 'nobody') {
    return res.status(403).json({ error: 'Cet utilisateur n’accepte pas de nouveaux messages.' });
  }
  if (targetSettings.privacyContactMe === 'contacts' && !isContact(targetUserId, req.userId!)) {
    return res.status(403).json({ error: 'Cet utilisateur n’accepte que les messages de ses contacts.' });
  }

  const existing = db
    .prepare(
      `SELECT c.id FROM conversations c
       JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
       JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
       WHERE c.type = 'direct'
       LIMIT 1`
    )
    .get(req.userId!, targetUserId) as { id: string } | undefined;

  if (existing) {
    syncConversationToSupabase(existing.id).catch(() => {});
    return res.json({ conversation: hydrateConversation(existing.id, req.userId!) });
  }

  const remoteExistingId = await findDirectConversationInSupabase(req.userId!, targetUserId).catch(() => null);
  if (remoteExistingId) {
    return res.json({ conversation: hydrateConversation(remoteExistingId, req.userId!) });
  }

  const convId = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO conversations (id, type, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(convId, 'direct', req.userId!, now, now);

  db.prepare(
    'INSERT INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), convId, req.userId!, 'member', now);

  db.prepare(
    'INSERT INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), convId, targetUserId, 'member', now);

  await syncConversationToSupabase(convId).catch(() => {});

  const hydratedForMe = hydrateConversation(convId, req.userId!);
  const hydratedForTarget = hydrateConversation(convId, targetUserId);
  sendToUser(targetUserId, 'conversation:new', hydratedForTarget);
  res.status(201).json({ conversation: hydratedForMe });
});

app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const convId = req.params.id;
  let isMember = db
    .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, req.userId!);
  if (!isMember) {
    await hydrateConversationsFromSupabase(req.userId!).catch(() => {});
    isMember = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.userId!);
  }
  if (!isMember) return res.status(403).json({ error: 'Accès refusé.' });

  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const before = req.query.before ? String(req.query.before) : null;

  if (!before) {
    await hydrateConversationMessagesFromSupabase(convId).catch(() => {});
  }

  const rows = (before
    ? db
        .prepare(
          `SELECT m.* FROM messages m
           WHERE m.conversation_id = ? AND m.created_at < ?
           AND NOT EXISTS (SELECT 1 FROM deleted_messages_for_user d WHERE d.message_id = m.id AND d.user_id = ?)
           ORDER BY m.created_at DESC LIMIT ?`
        )
        .all(convId, before, req.userId!, limit)
    : db
        .prepare(
          `SELECT m.* FROM messages m
           WHERE m.conversation_id = ?
           AND NOT EXISTS (SELECT 1 FROM deleted_messages_for_user d WHERE d.message_id = m.id AND d.user_id = ?)
           ORDER BY m.created_at DESC LIMIT ?`
        )
        .all(convId, req.userId!, limit)) as Array<Record<string, any>>;

  const messages = rows.reverse().map((r) => hydrateMessage(r, req.userId!));
  const pinnedRows = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? AND is_pinned = 1 AND is_deleted_for_all = 0 ORDER BY created_at DESC')
    .all(convId) as Array<Record<string, any>>;

  res.json({
    messages,
    pinnedMessages: pinnedRows.map((r) => hydrateMessage(r, req.userId!)),
    hasMore: rows.length === limit,
  });
});

app.get('/api/conversations/:id/search', requireAuth, (req: AuthRequest, res) => {
  const convId = req.params.id;
  const isMember = db
    .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, req.userId!);
  if (!isMember) return res.status(403).json({ error: 'Accès refusé.' });

  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ messages: [] });

  const rows = db
    .prepare(
      `SELECT * FROM messages m
       WHERE m.conversation_id = ? AND m.is_deleted_for_all = 0 AND LOWER(m.content) LIKE ?
       AND NOT EXISTS (SELECT 1 FROM deleted_messages_for_user d WHERE d.message_id = m.id AND d.user_id = ?)
       ORDER BY m.created_at DESC LIMIT 40`
    )
    .all(convId, `%${q}%`, req.userId!) as Array<Record<string, any>>;

  res.json({ messages: rows.map((r) => hydrateMessage(r, req.userId!)) });
});

app.post('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  try {
    const convId = req.params.id;
    const isMember = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.userId!);
    if (!isMember) return res.status(403).json({ error: 'Accès refusé.' });

    const { type = 'text', content = '', replyToId, forwardedFromId, clientMessageId, attachments = [] } = req.body || {};

    // Check community posting permission if channel
    const conv = db.prepare('SELECT community_id, type FROM conversations WHERE id = ?').get(convId) as
      | { community_id: string | null; type: string }
      | undefined;
    if (conv?.community_id) {
      const cm = db
        .prepare('SELECT can_post FROM community_members WHERE community_id = ? AND user_id = ?')
        .get(conv.community_id, req.userId!) as { can_post: number } | undefined;
      if (!cm || !cm.can_post) {
        return res.status(403).json({ error: 'Vous n’avez pas la permission d’écrire dans ce salon.' });
      }
    }

    // Check block in direct conversation
    const members = db
      .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
      .all(convId) as Array<{ user_id: string }>;
    if (conv?.type === 'direct') {
      const other = members.find((m) => m.user_id !== req.userId!);
      if (other && isBlockedBetween(req.userId!, other.user_id)) {
        return res.status(403).json({ error: 'Envoi impossible : utilisateur bloqué.' });
      }
    }

    // Idempotency guard against duplicate sends / reconnect races
    if (clientMessageId) {
      const existing = db
        .prepare('SELECT * FROM messages WHERE sender_id = ? AND client_message_id = ?')
        .get(req.userId!, String(clientMessageId)) as Record<string, any> | undefined;
      if (existing) {
        syncMessageToSupabase(existing.id).catch(() => {});
        return res.json({ message: hydrateMessage(existing, req.userId!) });
      }
    }

    const msgId = crypto.randomUUID();
    const now = new Date().toISOString();

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO messages (id, client_message_id, conversation_id, sender_id, type, content, reply_to_id, forwarded_from_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        msgId,
        clientMessageId ? String(clientMessageId) : null,
        convId,
        req.userId!,
        type,
        String(content || ''),
        replyToId || null,
        forwardedFromId || null,
        now,
        now
      );

      if (Array.isArray(attachments)) {
        for (const att of attachments) {
          const cleanMime = normalizeMediaMime(String(att.mimeType || 'application/octet-stream'), String(att.fileName || ''));
          db.prepare(
            'INSERT INTO attachments (id, message_id, file_name, mime_type, size_bytes, url, storage_path, duration_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
          ).run(
            crypto.randomUUID(),
            msgId,
            String(att.fileName || 'fichier'),
            cleanMime,
            Number(att.sizeBytes || 0),
            String(att.url || ''),
            att.storagePath ? String(att.storagePath) : null,
            att.durationSec ? Number(att.durationSec) : null
          );
        }
      }

      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);

      for (const m of members) {
        const isOnline = userSockets.has(m.user_id);
        const status = m.user_id === req.userId! ? 'read' : isOnline ? 'delivered' : 'sent';
        db.prepare(
          'INSERT OR REPLACE INTO message_receipts (message_id, user_id, status, updated_at) VALUES (?, ?, ?, ?)'
        ).run(msgId, m.user_id, status, now);
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    clearTypingForUserInConv(convId, req.userId!, true);

    const senderProfile = db.prepare('SELECT first_name, last_name FROM profiles WHERE id = ?').get(req.userId!) as {
      first_name: string;
      last_name: string;
    };
    const senderLabel = `${senderProfile.first_name} ${senderProfile.last_name}`.trim();

    for (const m of members) {
      const hydrated = hydrateMessage(
        db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, any>,
        m.user_id
      );
      sendToUser(m.user_id, 'message:new', hydrated);

      if (m.user_id !== req.userId!) {
        createNotification(
          m.user_id,
          type === 'audio' ? 'voice' : 'message',
          senderLabel,
          type === 'audio' ? 'Message vocal' : String(content || 'Pièce jointe').slice(0, 80),
          convId
        );
      }
    }

    await syncMessageToSupabase(msgId).catch(() => {});

    const mine = hydrateMessage(
      db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId) as Record<string, any>,
      req.userId!
    );
    res.status(201).json({ message: mine });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Erreur lors de l’envoi du message.' });
  }
});

app.patch('/api/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!msg) return res.status(404).json({ error: 'Message introuvable.' });
  if (msg.sender_id !== req.userId) return res.status(403).json({ error: 'Seul l’auteur peut modifier ce message.' });

  const content = String(req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Le message ne peut pas être vide.' });

  const now = new Date().toISOString();
  db.prepare('UPDATE messages SET content = ?, is_edited = 1, updated_at = ? WHERE id = ?').run(
    content,
    now,
    msg.id
  );
  await syncMessageMutationToSupabase(msg.id, { content, is_edited: true, updated_at: now }).catch(() => {});
  const updated = hydrateMessage(
    db.prepare('SELECT * FROM messages WHERE id = ?').get(msg.id) as Record<string, any>,
    req.userId!
  );
  broadcastToConversation(msg.conversation_id, 'message:updated', updated);
  res.json({ message: updated });
});

app.delete('/api/messages/:id', requireAuth, async (req: AuthRequest, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!msg) return res.status(404).json({ error: 'Message introuvable.' });

  const scope = req.query.scope === 'all' ? 'all' : 'me';
  if (scope === 'all') {
    if (msg.sender_id !== req.userId) {
      return res.status(403).json({ error: 'Seul l’auteur peut supprimer pour tout le monde.' });
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE messages SET is_deleted_for_all = 1, content = ?, updated_at = ? WHERE id = ?').run(
      '',
      now,
      msg.id
    );
    await syncMessageMutationToSupabase(msg.id, {
      is_deleted_for_all: true,
      content: '',
      updated_at: now,
    }).catch(() => {});
    broadcastToConversation(msg.conversation_id, 'message:deleted', {
      messageId: msg.id,
      conversationId: msg.conversation_id,
      scope: 'all',
    });
  } else {
    db.prepare('INSERT OR IGNORE INTO deleted_messages_for_user (message_id, user_id) VALUES (?, ?)').run(
      msg.id,
      req.userId!
    );
  }
  res.json({ ok: true });
});

app.post('/api/messages/:id/reactions', requireAuth, async (req: AuthRequest, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!msg) return res.status(404).json({ error: 'Message introuvable.' });

  const emoji = String(req.body?.emoji || '').slice(0, 8);
  if (!emoji) return res.status(400).json({ error: 'Réaction invalide.' });

  const existing = db
    .prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(msg.id, req.userId!, emoji) as { id: string } | undefined;

  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE id = ?').run(existing.id);
    syncMessageReactionToSupabase({ action: 'delete', messageId: msg.id, userId: req.userId!, emoji }).catch(() => {});
  } else {
    const reactId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare('INSERT INTO message_reactions (id, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)').run(
      reactId,
      msg.id,
      req.userId!,
      emoji,
      createdAt
    );
    syncMessageReactionToSupabase({
      action: 'insert',
      id: reactId,
      messageId: msg.id,
      userId: req.userId!,
      emoji,
      createdAt,
    }).catch(() => {});
    if (msg.sender_id !== req.userId) {
      createNotification(msg.sender_id, 'reaction', 'Nouvelle réaction', `${emoji} sur votre message`, msg.conversation_id);
    }
  }

  const reactions = db
    .prepare('SELECT id, message_id, user_id, emoji, created_at FROM message_reactions WHERE message_id = ?')
    .all(msg.id)
    .map((r: any) => ({
      id: r.id,
      messageId: r.message_id,
      userId: r.user_id,
      emoji: r.emoji,
      createdAt: r.created_at,
    }));

  broadcastToConversation(msg.conversation_id, 'message:reaction', {
    messageId: msg.id,
    conversationId: msg.conversation_id,
    reactions,
  });
  res.json({ reactions });
});

app.post('/api/messages/:id/pin', requireAuth, async (req: AuthRequest, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!msg) return res.status(404).json({ error: 'Message introuvable.' });
  const nextPinned = msg.is_pinned ? 0 : 1;
  db.prepare('UPDATE messages SET is_pinned = ? WHERE id = ?').run(nextPinned, msg.id);
  syncMessageMutationToSupabase(msg.id, { is_pinned: Boolean(nextPinned) }).catch(() => {});
  broadcastToConversation(msg.conversation_id, 'message:pinned', {
    messageId: msg.id,
    conversationId: msg.conversation_id,
    isPinned: Boolean(nextPinned),
  });
  res.json({ isPinned: Boolean(nextPinned) });
});

app.post('/api/messages/:id/star', requireAuth, (req: AuthRequest, res) => {
  const existing = db
    .prepare('SELECT 1 FROM starred_messages WHERE message_id = ? AND user_id = ?')
    .get(req.params.id, req.userId!);
  if (existing) {
    db.prepare('DELETE FROM starred_messages WHERE message_id = ? AND user_id = ?').run(req.params.id, req.userId!);
    return res.json({ isStarred: false });
  }
  db.prepare('INSERT INTO starred_messages (message_id, user_id, created_at) VALUES (?, ?, ?)').run(
    req.params.id,
    req.userId!,
    new Date().toISOString()
  );
  res.json({ isStarred: true });
});

app.post('/api/conversations/:id/read', requireAuth, (req: AuthRequest, res) => {
  const convId = req.params.id;
  const now = new Date().toISOString();
  const unread = db
    .prepare(
      `SELECT id, sender_id FROM messages WHERE conversation_id = ? AND sender_id != ?
       AND NOT EXISTS (SELECT 1 FROM message_receipts mr WHERE mr.message_id = messages.id AND mr.user_id = ? AND mr.status = 'read')`
    )
    .all(convId, req.userId!, req.userId!) as Array<{ id: string; sender_id: string }>;

  for (const m of unread) {
    db.prepare('INSERT OR REPLACE INTO message_receipts (message_id, user_id, status, updated_at) VALUES (?, ?, ?, ?)').run(
      m.id,
      req.userId!,
      'read',
      now
    );
    syncMessageReceiptToSupabase(m.id, req.userId!, 'read', now).catch(() => {});
    sendToUser(m.sender_id, 'message:receipt', {
      conversationId: convId,
      messageId: m.id,
      userId: req.userId!,
      status: 'read',
    });
  }
  res.json({ readCount: unread.length });
});

// =============================================================================
// BLOU CIRCLES (STEP 1 — CORE STRUCTURE, NO CHAT)
// =============================================================================

const ALLOWED_CIRCLE_CATEGORIES = new Set([
  'education',
  'technology',
  'entrepreneurship',
  'culture',
  'business',
  'wellness',
  'community',
  'general',
]);

const ALLOWED_CIRCLE_PRIVACIES = new Set(['private', 'hidden', 'discoverable']);

function hydrateCircle(circleRow: Record<string, any>, viewerId: string) {
  const membersRows = db
    .prepare(
      `SELECT cm.user_id, cm.role, cm.joined_at, p.*
       FROM circle_members cm
       JOIN profiles p ON p.id = cm.user_id
       WHERE cm.circle_id = ?
       ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, cm.joined_at ASC`
    )
    .all(circleRow.id) as Array<Record<string, any>>;

  const myRow = membersRows.find((m) => m.user_id === viewerId);
  const isMember = Boolean(myRow);

  return {
    id: circleRow.id,
    name: circleRow.name,
    description: circleRow.description || '',
    coverUrl: circleRow.cover_url || null,
    category: circleRow.category,
    accentColor: circleRow.accent_color || '#080808',
    privacy: circleRow.privacy as 'private' | 'hidden' | 'discoverable',
    createdBy: circleRow.created_by,
    memberCount: membersRows.length,
    isMember,
    myRole: (myRow?.role as 'owner' | 'admin' | 'member') || null,
    members: isMember
      ? membersRows.map((m) => ({
          userId: m.user_id,
          role: m.role,
          joinedAt: m.joined_at,
          profile: formatProfile(m as Record<string, any>, viewerId),
        }))
      : [],
    createdAt: circleRow.created_at,
    updatedAt: circleRow.updated_at,
  };
}

app.get('/api/circles', requireAuth, (req: AuthRequest, res) => {
  const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

  const rows = db
    .prepare(
      `SELECT c.* FROM circles c
       WHERE c.created_by = ?
          OR EXISTS (SELECT 1 FROM circle_members cm WHERE cm.circle_id = c.id AND cm.user_id = ?)
          OR c.privacy = 'discoverable'
       ORDER BY c.updated_at DESC, c.created_at DESC`
    )
    .all(req.userId!, req.userId!) as Array<Record<string, any>>;

  const filtered = rows
    .filter((c) => {
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.description || '').toLowerCase().includes(q) ||
        String(c.category || '').toLowerCase().includes(q)
      );
    })
    .map((c) => hydrateCircle(c, req.userId!));

  res.json({ circles: filtered });
});

app.get('/api/circles/:id', requireAuth, (req: AuthRequest, res) => {
  const circleRow = db.prepare('SELECT * FROM circles WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!circleRow) {
    return res.status(404).json({ error: 'Circle introuvable.' });
  }

  const membership = db
    .prepare('SELECT role FROM circle_members WHERE circle_id = ? AND user_id = ?')
    .get(circleRow.id, req.userId!) as { role: string } | undefined;

  if (!membership && circleRow.created_by !== req.userId && circleRow.privacy !== 'discoverable') {
    if (circleRow.privacy === 'hidden') {
      return res.status(404).json({ error: 'Circle introuvable.' });
    }
    return res.status(403).json({ error: 'Ce Circle est privé. L’accès est réservé aux membres.' });
  }

  res.json({ circle: hydrateCircle(circleRow, req.userId!) });
});

app.post('/api/circles', requireAuth, (req: AuthRequest, res) => {
  const rawName = String(req.body?.name || '').trim();
  const rawDescription = String(req.body?.description || '').trim();
  const rawCategory = String(req.body?.category || 'community').trim();
  const rawAccentColor = String(req.body?.accentColor || '#080808').trim();
  const rawPrivacy = String(req.body?.privacy || 'private').trim();
  const rawCoverUrl = req.body?.coverUrl ? String(req.body.coverUrl).trim() : null;

  if (rawName.length < 2 || rawName.length > 80) {
    return res.status(400).json({ error: 'Le nom du Circle doit contenir entre 2 et 80 caractères.' });
  }
  if (rawDescription.length > 500) {
    return res.status(400).json({ error: 'La description ne doit pas dépasser 500 caractères.' });
  }
  if (!ALLOWED_CIRCLE_CATEGORIES.has(rawCategory)) {
    return res.status(400).json({ error: 'Catégorie de Circle invalide.' });
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(rawAccentColor)) {
    return res.status(400).json({ error: 'Couleur d’identification invalide.' });
  }
  if (!ALLOWED_CIRCLE_PRIVACIES.has(rawPrivacy)) {
    return res.status(400).json({ error: 'Niveau de confidentialité invalide.' });
  }
  if (rawCoverUrl && !/^\/uploads\/[a-zA-Z0-9._-]+$/.test(rawCoverUrl)) {
    return res.status(400).json({ error: 'Image de couverture invalide.' });
  }

  const circleId = crypto.randomUUID();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO circles (id, name, description, cover_url, category, accent_color, privacy, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      circleId,
      rawName,
      rawDescription,
      rawCoverUrl,
      rawCategory,
      rawAccentColor.toUpperCase(),
      rawPrivacy,
      req.userId!,
      now,
      now
    );

    db.prepare(
      `INSERT INTO circle_members (circle_id, user_id, role, joined_at)
       VALUES (?, ?, 'owner', ?)`
    ).run(circleId, req.userId!, now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = db.prepare('SELECT * FROM circles WHERE id = ?').get(circleId) as Record<string, any>;
  res.status(201).json({ circle: hydrateCircle(created, req.userId!) });
});

app.post('/api/circles/:id/join', requireAuth, (req: AuthRequest, res) => {
  const circleRow = db.prepare('SELECT * FROM circles WHERE id = ?').get(req.params.id) as Record<string, any> | undefined;
  if (!circleRow) {
    return res.status(404).json({ error: 'Circle introuvable.' });
  }

  const existing = db
    .prepare('SELECT role FROM circle_members WHERE circle_id = ? AND user_id = ?')
    .get(circleRow.id, req.userId!);

  if (!existing && circleRow.privacy !== 'discoverable') {
    if (circleRow.privacy === 'hidden') {
      return res.status(404).json({ error: 'Circle introuvable.' });
    }
    return res.status(403).json({ error: 'Ce Circle est privé. Vous ne pouvez pas le rejoindre sans invitation.' });
  }

  if (!existing) {
    db.prepare('INSERT OR IGNORE INTO circle_members (circle_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
      circleRow.id,
      req.userId!,
      'member',
      new Date().toISOString()
    );
  }

  const updated = db.prepare('SELECT * FROM circles WHERE id = ?').get(circleRow.id) as Record<string, any>;
  res.json({ circle: hydrateCircle(updated, req.userId!) });
});

app.post('/api/circles/:id/leave', requireAuth, (req: AuthRequest, res) => {
  const membership = db
    .prepare('SELECT role FROM circle_members WHERE circle_id = ? AND user_id = ?')
    .get(req.params.id, req.userId!) as { role: string } | undefined;

  if (!membership) {
    return res.status(404).json({ error: 'Vous n’êtes pas membre de ce Circle.' });
  }
  if (membership.role === 'owner') {
    return res.status(400).json({ error: 'Le fondateur ne peut pas quitter son Circle. Vous pouvez le supprimer.' });
  }

  db.prepare('DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?').run(req.params.id, req.userId!);
  res.json({ ok: true });
});

app.delete('/api/circles/:id', requireAuth, (req: AuthRequest, res) => {
  const circleRow = db.prepare('SELECT id, created_by FROM circles WHERE id = ?').get(req.params.id) as
    | { id: string; created_by: string }
    | undefined;
  if (!circleRow) {
    return res.status(404).json({ error: 'Circle introuvable.' });
  }
  if (circleRow.created_by !== req.userId) {
    return res.status(403).json({ error: 'Seul le fondateur peut supprimer ce Circle.' });
  }

  db.prepare('DELETE FROM circles WHERE id = ?').run(circleRow.id);
  res.json({ ok: true });
});

// =============================================================================
// COMMUNITIES
// =============================================================================

function hydrateCommunity(commRow: Record<string, any>, viewerId: string) {
  const channels = db
    .prepare('SELECT * FROM community_channels WHERE community_id = ? ORDER BY created_at ASC')
    .all(commRow.id)
    .map((ch: any) => ({
      id: ch.id,
      communityId: ch.community_id,
      conversationId: ch.conversation_id,
      name: ch.name,
      description: ch.description,
      createdAt: ch.created_at,
    }));

  const membersRows = db
    .prepare(
      `SELECT cm.user_id, cm.role, cm.can_post, cm.can_invite, cm.joined_at, p.*
       FROM community_members cm JOIN profiles p ON p.id = cm.user_id
       WHERE cm.community_id = ?`
    )
    .all(commRow.id) as Array<Record<string, any>>;

  const myRow = membersRows.find((m) => m.user_id === viewerId);

  return {
    id: commRow.id,
    name: commRow.name,
    description: commRow.description,
    category: commRow.category,
    avatarUrl: commRow.avatar_url,
    inviteCode: commRow.invite_code,
    createdBy: commRow.created_by,
    memberCount: membersRows.length,
    isMember: Boolean(myRow),
    myRole: myRow?.role || null,
    channels,
    members: membersRows.map((m) => ({
      userId: m.user_id,
      role: m.role,
      canPost: Boolean(m.can_post),
      canInvite: Boolean(m.can_invite),
      joinedAt: m.joined_at,
      profile: formatProfile(m as Record<string, any>, viewerId),
    })),
    createdAt: commRow.created_at,
  };
}

app.get('/api/communities', requireAuth, (req: AuthRequest, res) => {
  const category = req.query.category ? String(req.query.category) : '';
  const q = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

  const rows = db.prepare('SELECT * FROM communities ORDER BY created_at DESC').all() as Array<Record<string, any>>;
  const filtered = rows
    .filter((c) => (!category || category === 'all' || c.category === category))
    .filter((c) => (!q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)))
    .map((c) => hydrateCommunity(c, req.userId!));

  res.json({ communities: filtered });
});

app.post('/api/communities', requireAuth, (req: AuthRequest, res) => {
  const { name, description = '', category = 'general', avatarUrl } = req.body || {};
  if (!String(name || '').trim()) {
    return res.status(400).json({ error: 'Le nom de la communauté est requis.' });
  }

  const commId = crypto.randomUUID();
  const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO communities (id, name, description, category, avatar_url, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(commId, String(name).trim(), String(description).trim(), category, avatarUrl || null, inviteCode, req.userId!, now);

  db.prepare(
    'INSERT INTO community_members (community_id, user_id, role, can_post, can_invite, joined_at) VALUES (?, ?, ?, 1, 1, ?)'
  ).run(commId, req.userId!, 'owner', now);

  // Create default #général channel + backing conversation
  const convId = crypto.randomUUID();
  const channelId = crypto.randomUUID();
  db.prepare(
    'INSERT INTO conversations (id, type, title, community_id, channel_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(convId, 'channel', `${String(name).trim()} · général`, commId, channelId, req.userId!, now, now);

  db.prepare(
    'INSERT INTO community_channels (id, community_id, conversation_id, name, description, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(channelId, commId, convId, 'général', 'Salon principal de la communauté', now);

  db.prepare(
    'INSERT INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), convId, req.userId!, 'owner', now);

  const commRow = db.prepare('SELECT * FROM communities WHERE id = ?').get(commId) as Record<string, any>;
  res.status(201).json({ community: hydrateCommunity(commRow, req.userId!) });
});

app.post('/api/communities/join/:inviteCode', requireAuth, (req: AuthRequest, res) => {
  const code = String(req.params.inviteCode || '').trim().toUpperCase();
  const comm = db.prepare('SELECT * FROM communities WHERE invite_code = ?').get(code) as Record<string, any> | undefined;
  if (!comm) return res.status(404).json({ error: "Lien d'invitation invalide." });

  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO community_members (community_id, user_id, role, can_post, can_invite, joined_at) VALUES (?, ?, ?, 1, 1, ?)'
  ).run(comm.id, req.userId!, 'member', now);

  const channels = db
    .prepare('SELECT conversation_id FROM community_channels WHERE community_id = ?')
    .all(comm.id) as Array<{ conversation_id: string }>;
  for (const ch of channels) {
    db.prepare(
      'INSERT OR IGNORE INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), ch.conversation_id, req.userId!, 'member', now);
  }

  // Notify admins
  const admins = db
    .prepare("SELECT user_id FROM community_members WHERE community_id = ? AND role IN ('owner', 'admin') AND user_id != ?")
    .all(comm.id, req.userId!) as Array<{ user_id: string }>;
  const me = db.prepare('SELECT first_name, last_name FROM profiles WHERE id = ?').get(req.userId!) as {
    first_name: string;
    last_name: string;
  };
  for (const a of admins) {
    createNotification(a.user_id, 'community_member', comm.name, `${me.first_name} ${me.last_name} a rejoint la communauté`, comm.id);
  }

  res.json({ community: hydrateCommunity(comm, req.userId!) });
});

app.post('/api/communities/:id/channels', requireAuth, (req: AuthRequest, res) => {
  const commId = req.params.id;
  const myMember = db
    .prepare('SELECT role FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(commId, req.userId!) as { role: string } | undefined;
  if (!myMember || !['owner', 'admin'].includes(myMember.role)) {
    return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  }

  const comm = db.prepare('SELECT * FROM communities WHERE id = ?').get(commId) as Record<string, any>;
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nom du salon requis.' });

  const now = new Date().toISOString();
  const convId = crypto.randomUUID();
  const channelId = crypto.randomUUID();

  db.prepare(
    'INSERT INTO conversations (id, type, title, community_id, channel_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(convId, 'channel', `${comm.name} · ${name}`, commId, channelId, req.userId!, now, now);

  db.prepare(
    'INSERT INTO community_channels (id, community_id, conversation_id, name, description, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(channelId, commId, convId, name, req.body?.description ? String(req.body.description).trim() : null, now);

  const members = db
    .prepare('SELECT user_id, role FROM community_members WHERE community_id = ?')
    .all(commId) as Array<{ user_id: string; role: string }>;
  for (const m of members) {
    db.prepare(
      'INSERT OR IGNORE INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), convId, m.user_id, m.role, now);
  }

  res.status(201).json({ community: hydrateCommunity(comm, req.userId!) });
});

app.post('/api/communities/:id/members', requireAuth, (req: AuthRequest, res) => {
  const commId = req.params.id;
  const myMember = db
    .prepare('SELECT role, can_invite FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(commId, req.userId!) as { role: string; can_invite: number } | undefined;
  if (!myMember || (!myMember.can_invite && myMember.role === 'member')) {
    return res.status(403).json({ error: 'Permission requise pour inviter.' });
  }

  const username = String(req.body?.username || '').replace(/^@+/, '').toLowerCase();
  const target = db.prepare('SELECT id FROM profiles WHERE username_lower = ?').get(username) as { id: string } | undefined;
  if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });

  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO community_members (community_id, user_id, role, can_post, can_invite, joined_at) VALUES (?, ?, ?, 1, 1, ?)'
  ).run(commId, target.id, 'member', now);

  const channels = db
    .prepare('SELECT conversation_id FROM community_channels WHERE community_id = ?')
    .all(commId) as Array<{ conversation_id: string }>;
  for (const ch of channels) {
    db.prepare(
      'INSERT OR IGNORE INTO conversation_members (id, conversation_id, user_id, role, joined_at) VALUES (?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), ch.conversation_id, target.id, 'member', now);
  }

  const comm = db.prepare('SELECT * FROM communities WHERE id = ?').get(commId) as Record<string, any>;
  createNotification(target.id, 'community_invite', comm.name, `Vous avez été ajouté à la communauté ${comm.name}`, commId);
  res.json({ community: hydrateCommunity(comm, req.userId!) });
});

app.patch('/api/communities/:id/members/:userId', requireAuth, (req: AuthRequest, res) => {
  const commId = req.params.id;
  const myMember = db
    .prepare('SELECT role FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(commId, req.userId!) as { role: string } | undefined;
  if (!myMember || !['owner', 'admin'].includes(myMember.role)) {
    return res.status(403).json({ error: 'Réservé aux administrateurs.' });
  }
  const { role, canPost, canInvite } = req.body || {};
  db.prepare(
    `UPDATE community_members SET
      role = COALESCE(?, role),
      can_post = COALESCE(?, can_post),
      can_invite = COALESCE(?, can_invite)
     WHERE community_id = ? AND user_id = ? AND role != 'owner'`
  ).run(
    role || null,
    canPost !== undefined ? (canPost ? 1 : 0) : null,
    canInvite !== undefined ? (canInvite ? 1 : 0) : null,
    commId,
    req.params.userId
  );
  const comm = db.prepare('SELECT * FROM communities WHERE id = ?').get(commId) as Record<string, any>;
  res.json({ community: hydrateCommunity(comm, req.userId!) });
});

app.delete('/api/communities/:id/members/:userId', requireAuth, (req: AuthRequest, res) => {
  const commId = req.params.id;
  const targetUserId = req.params.userId;
  const isSelf = targetUserId === req.userId;

  if (!isSelf) {
    const myMember = db
      .prepare('SELECT role FROM community_members WHERE community_id = ? AND user_id = ?')
      .get(commId, req.userId!) as { role: string } | undefined;
    if (!myMember || !['owner', 'admin'].includes(myMember.role)) {
      return res.status(403).json({ error: 'Permission insuffisante.' });
    }
  }

  db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(commId, targetUserId);
  const channels = db
    .prepare('SELECT conversation_id FROM community_channels WHERE community_id = ?')
    .all(commId) as Array<{ conversation_id: string }>;
  for (const ch of channels) {
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(
      ch.conversation_id,
      targetUserId
    );
  }
  res.json({ ok: true });
});

// =============================================================================
// WEBRTC CALLS & SIGNALING
// =============================================================================

app.get('/api/webrtc/config', requireAuth, (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  const turnConfigured = Boolean(process.env.TURN_URL);
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    });
  }
  res.json({ iceServers, turnConfigured });
});

app.get('/api/calls', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare(
      `SELECT c.* FROM calls c
       JOIN call_participants cp ON cp.call_id = c.id
       WHERE cp.user_id = ?
       ORDER BY c.started_at DESC LIMIT 50`
    )
    .all(req.userId!) as Array<Record<string, any>>;

  const calls = rows.map((c) => {
    const parts = db
      .prepare(
        `SELECT cp.user_id, cp.status, p.first_name, p.last_name, p.username, p.avatar_url
         FROM call_participants cp JOIN profiles p ON p.id = cp.user_id WHERE cp.call_id = ?`
      )
      .all(c.id) as Array<Record<string, any>>;
    const durationSec =
      c.ended_at && c.started_at
        ? Math.max(0, Math.round((new Date(c.ended_at).getTime() - new Date(c.started_at).getTime()) / 1000))
        : null;
    return {
      id: c.id,
      conversationId: c.conversation_id,
      initiatorId: c.initiator_id,
      callType: c.call_type,
      isGroup: Boolean(c.is_group),
      status: c.status,
      startedAt: c.started_at,
      endedAt: c.ended_at,
      durationSec,
      participants: parts.map((p) => ({
        userId: p.user_id,
        firstName: p.first_name,
        lastName: p.last_name,
        username: p.username,
        avatarUrl: p.avatar_url,
        status: p.status,
      })),
    };
  });

  res.json({ calls });
});

app.post('/api/calls', requireAuth, (req: AuthRequest, res) => {
  const { conversationId, callType = 'audio' } = req.body || {};
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(conversationId) as Array<{ user_id: string }>;
  if (!members.some((m) => m.user_id === req.userId)) {
    return res.status(403).json({ error: 'Accès refusé.' });
  }

  const callId = crypto.randomUUID();
  const now = new Date().toISOString();
  const isGroup = members.length > 2;

  db.prepare(
    'INSERT INTO calls (id, conversation_id, initiator_id, call_type, is_group, status, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(callId, conversationId, req.userId!, callType, isGroup ? 1 : 0, 'ringing', now);

  const callerProfile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;
  const callerFormatted = formatProfile(callerProfile, req.userId!);

  for (const m of members) {
    const status = m.user_id === req.userId! ? 'joined' : 'invited';
    db.prepare('INSERT INTO call_participants (call_id, user_id, status, joined_at) VALUES (?, ?, ?, ?)').run(
      callId,
      m.user_id,
      status,
      m.user_id === req.userId! ? now : null
    );
    if (m.user_id !== req.userId!) {
      sendToUser(m.user_id, 'call:incoming', {
        callId,
        conversationId,
        callType,
        isGroup,
        caller: callerFormatted,
      });
      createNotification(
        m.user_id,
        'incoming_call',
        callType === 'video' ? 'Appel vidéo entrant' : 'Appel audio entrant',
        `${callerFormatted.firstName} ${callerFormatted.lastName} vous appelle`,
        callId
      );
    }
  }

  res.status(201).json({ callId, conversationId, callType, isGroup });
});

app.patch('/api/calls/:id', requireAuth, (req: AuthRequest, res) => {
  const callId = req.params.id;
  const { status } = req.body || {};
  const call = db.prepare('SELECT * FROM calls WHERE id = ?').get(callId) as Record<string, any> | undefined;
  if (!call) return res.status(404).json({ error: 'Appel introuvable.' });

  const now = new Date().toISOString();
  if (status === 'active') {
    db.prepare('UPDATE calls SET status = ? WHERE id = ?').run('active', callId);
    db.prepare('UPDATE call_participants SET status = ?, joined_at = ? WHERE call_id = ? AND user_id = ?').run(
      'joined',
      now,
      callId,
      req.userId!
    );
    broadcastToConversation(call.conversation_id, 'call:accepted', { callId, userId: req.userId! }, req.userId!);
  } else if (status === 'declined' || status === 'missed' || status === 'ended') {
    db.prepare('UPDATE calls SET status = ?, ended_at = ? WHERE id = ?').run(status, now, callId);
    db.prepare('UPDATE call_participants SET status = ?, left_at = ? WHERE call_id = ? AND user_id = ?').run(
      status === 'declined' ? 'declined' : 'left',
      now,
      callId,
      req.userId!
    );
    broadcastToConversation(
      call.conversation_id,
      status === 'declined' ? 'call:declined' : 'call:ended',
      { callId, userId: req.userId!, status },
      req.userId!
    );
    if (status === 'missed') {
      const parts = db
        .prepare('SELECT user_id FROM call_participants WHERE call_id = ? AND user_id != ?')
        .all(callId, req.userId!) as Array<{ user_id: string }>;
      for (const p of parts) {
        createNotification(p.user_id, 'missed_call', 'Appel manqué', 'Vous avez manqué un appel sur BLOU.', callId);
      }
    }
  }
  res.json({ ok: true });
});

// =============================================================================
// NOTIFICATIONS
// =============================================================================

app.get('/api/notifications', requireAuth, (req: AuthRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(req.userId!) as Array<Record<string, any>>;
  res.json({
    notifications: rows.map((n) => ({
      id: n.id,
      userId: n.user_id,
      type: n.type,
      title: n.title,
      body: n.body,
      referenceId: n.reference_id,
      isRead: Boolean(n.is_read),
      createdAt: n.created_at,
    })),
  });
});

app.post('/api/notifications/read-all', requireAuth, (req: AuthRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.userId!);
  res.json({ ok: true });
});

// =============================================================================
// BLOU LIVE & CONNECTION REQUESTS ROUTES
// =============================================================================
registerLiveRoutes(app, {
  sendToUser,
  broadcastToLive,
  createNotification,
});

registerConnectionRoutes(app, {
  sendToUser,
  createNotification,
  getSupabaseConfig,
});

// =============================================================================
// HTTP + WEBSOCKET + VITE SERVER STARTUP
// =============================================================================

async function startServer() {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const wsAlive = new WeakMap<WebSocket, boolean>();
  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (wsAlive.get(client) === false) {
        client.terminate();
        continue;
      }
      wsAlive.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    }
  }, 25000);
  wss.on('close', () => clearInterval(heartbeatInterval));

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const token = url.searchParams.get('token') || '';
    const verified = verifySessionToken(token);
    if (!verified) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    wsAlive.set(ws, true);
    ws.on('pong', () => {
      wsAlive.set(ws, true);
    });

    const userId = verified.userId;
    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId)!.add(ws);

    db.prepare('UPDATE profiles SET is_online = 1, last_seen_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      userId
    );

    // Sync any currently active typers in this user's conversations
    syncActiveTypingToSocket(ws, userId);

    // Mark pending 'sent' messages as 'delivered' on reconnect
    const pendingMsgs = db
      .prepare(
        `SELECT m.id, m.conversation_id, m.sender_id FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
         WHERE cm.user_id = ? AND m.sender_id != ?
         AND EXISTS (SELECT 1 FROM message_receipts mr WHERE mr.message_id = m.id AND mr.user_id = ? AND mr.status = 'sent')`
      )
      .all(userId, userId, userId) as Array<{ id: string; conversation_id: string; sender_id: string }>;

    const now = new Date().toISOString();
    for (const pm of pendingMsgs) {
      db.prepare('UPDATE message_receipts SET status = ?, updated_at = ? WHERE message_id = ? AND user_id = ?').run(
        'delivered',
        now,
        pm.id,
        userId
      );
      syncMessageReceiptToSupabase(pm.id, userId, 'delivered', now).catch(() => {});
      sendToUser(pm.sender_id, 'message:receipt', {
        conversationId: pm.conversation_id,
        messageId: pm.id,
        userId,
        status: 'delivered',
      });
    }

    // Broadcast presence to conversation peers
    const peerRows = db
      .prepare(
        `SELECT DISTINCT cm2.user_id FROM conversation_members cm1
         JOIN conversation_members cm2 ON cm2.conversation_id = cm1.conversation_id
         WHERE cm1.user_id = ? AND cm2.user_id != ?`
      )
      .all(userId, userId) as Array<{ user_id: string }>;
    for (const p of peerRows) {
      sendToUser(p.user_id, 'presence:update', { userId, isOnline: true, lastSeenAt: now });
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; payload?: any };
        if (msg.event === 'typing:start' || msg.event === 'typing:stop') {
          const convId = String(msg.payload?.conversationId || '');
          if (!convId) return;
          const isMember = db
            .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
            .get(convId, userId);
          if (isMember) {
            if (msg.event === 'typing:start') {
              markTypingStart(convId, userId, ws);
            } else {
              clearTypingForUserInConv(convId, userId, true);
            }
          }
        } else if (msg.event === 'call:signal') {
          const { targetUserId, callId, conversationId, signal } = msg.payload || {};
          if (targetUserId) {
            sendToUser(targetUserId, 'call:signal', {
              callId,
              conversationId,
              fromUserId: userId,
              signal,
            });
          } else if (conversationId) {
            broadcastToConversation(
              conversationId,
              'call:signal',
              { callId, conversationId, fromUserId: userId, signal },
              userId
            );
          }
        } else if (msg.event === 'live:subscribe') {
          const liveId = String(msg.payload?.liveId || '');
          if (liveId) {
            const liveRow = db
              .prepare('SELECT id, visibility, creator_id FROM live_sessions WHERE id = ?')
              .get(liveId) as { id: string; visibility: string; creator_id: string } | undefined;
            if (liveRow) {
              const allowed =
                liveRow.visibility === 'public' ||
                liveRow.creator_id === userId ||
                Boolean(
                  db
                    .prepare("SELECT 1 FROM live_participants WHERE live_id = ? AND user_id = ? AND status IN ('invited', 'joined')")
                    .get(liveId, userId)
                ) ||
                Boolean(
                  db
                    .prepare("SELECT 1 FROM live_invitations WHERE live_id = ? AND invitee_id = ? AND status IN ('pending', 'accepted')")
                    .get(liveId, userId)
                );
              if (allowed) {
                if (!liveRoomSubscribers.has(liveId)) {
                  liveRoomSubscribers.set(liveId, new Map());
                }
                liveRoomSubscribers.get(liveId)!.set(ws, userId);
              }
            }
          }
        } else if (msg.event === 'live:unsubscribe') {
          const liveId = String(msg.payload?.liveId || '');
          if (liveId && liveRoomSubscribers.has(liveId)) {
            liveRoomSubscribers.get(liveId)!.delete(ws);
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      clearTypingForSocket(ws, userId);
      for (const [liveId, subs] of liveRoomSubscribers.entries()) {
        subs.delete(ws);
        if (subs.size === 0) {
          liveRoomSubscribers.delete(liveId);
        }
      }
      const set = userSockets.get(userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(userId);
          const offlineAt = new Date().toISOString();
          db.prepare('UPDATE profiles SET is_online = 0, last_seen_at = ? WHERE id = ?').run(offlineAt, userId);
          for (const p of peerRows) {
            sendToUser(p.user_id, 'presence:update', { userId, isOnline: false, lastSeenAt: offlineAt });
          }
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BLOU server running on http://0.0.0.0:${PORT}`);
  });

  const flushAndClose = () => {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore
    }
    server.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGINT', flushAndClose);
  process.once('SIGTERM', flushAndClose);
}

startServer();
