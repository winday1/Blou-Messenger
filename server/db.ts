import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'blou.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0,
  verification_code_hash TEXT,
  verification_expires_at TEXT,
  reset_code_hash TEXT,
  reset_expires_at TEXT,
  google_sub TEXT UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  blou_id TEXT,
  email TEXT NOT NULL,
  phone TEXT,
  country_code TEXT NOT NULL DEFAULT 'CD',
  city TEXT DEFAULT '',
  birth_date TEXT,
  bio TEXT DEFAULT '',
  avatar_url TEXT,
  is_online INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON profiles(username_lower);
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON profiles(phone);

CREATE TABLE IF NOT EXISTS user_contacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  contact_user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  alias TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, contact_user_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('direct', 'group', 'channel')),
  title TEXT,
  avatar_url TEXT,
  community_id TEXT,
  channel_id TEXT,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversation_members (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'admin', 'member')),
  joined_at TEXT NOT NULL,
  UNIQUE(conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_members_user ON conversation_members(user_id);
CREATE INDEX IF NOT EXISTS idx_conv_members_conv ON conversation_members(conversation_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  client_message_id TEXT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'text' CHECK(type IN ('text', 'image', 'video', 'audio', 'document', 'system')),
  content TEXT NOT NULL DEFAULT '',
  reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  forwarded_from_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  is_edited INTEGER NOT NULL DEFAULT 0,
  is_deleted_for_all INTEGER NOT NULL DEFAULT 0,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_dedup ON messages(sender_id, client_message_id) WHERE client_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS deleted_messages_for_user (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  PRIMARY KEY(message_id, user_id)
);

CREATE TABLE IF NOT EXISTS starred_messages (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(message_id, user_id)
);

CREATE TABLE IF NOT EXISTS message_reactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS message_receipts (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('sent', 'delivered', 'read')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(message_id, user_id)
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  url TEXT NOT NULL,
  storage_path TEXT,
  duration_sec INTEGER
);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  initiator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK(call_type IN ('audio', 'video')),
  is_group INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS call_participants (
  call_id TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited', 'joined', 'declined', 'left')),
  joined_at TEXT,
  left_at TEXT,
  PRIMARY KEY(call_id, user_id)
);

CREATE TABLE IF NOT EXISTS moments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK(type IN ('image', 'video', 'text')),
  media_url TEXT,
  text_content TEXT,
  caption TEXT,
  music_title TEXT,
  bg_tone TEXT,
  visibility TEXT NOT NULL DEFAULT 'contacts' CHECK(visibility IN ('everyone', 'contacts', 'nobody')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS moment_views (
  moment_id TEXT NOT NULL REFERENCES moments(id) ON DELETE CASCADE,
  viewer_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reaction TEXT,
  viewed_at TEXT NOT NULL,
  PRIMARY KEY(moment_id, viewer_id)
);

CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK(category IN ('education', 'technology', 'entrepreneurship', 'entertainment', 'business', 'general')),
  avatar_url TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_members (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'admin', 'member')),
  can_post INTEGER NOT NULL DEFAULT 1,
  can_invite INTEGER NOT NULL DEFAULT 1,
  joined_at TEXT NOT NULL,
  PRIMARY KEY(community_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_channels (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS user_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  reference_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light',
  language TEXT NOT NULL DEFAULT 'fr',
  privacy_photo TEXT NOT NULL DEFAULT 'everyone',
  privacy_moments TEXT NOT NULL DEFAULT 'contacts',
  privacy_online TEXT NOT NULL DEFAULT 'everyone',
  privacy_last_seen TEXT NOT NULL DEFAULT 'contacts',
  privacy_group_add TEXT NOT NULL DEFAULT 'everyone',
  privacy_contact_me TEXT NOT NULL DEFAULT 'everyone',
  privacy_phone_search INTEGER NOT NULL DEFAULT 0,
  blou_connect_enabled INTEGER NOT NULL DEFAULT 0,
  manual_media_download INTEGER NOT NULL DEFAULT 0,
  image_compression_quality INTEGER NOT NULL DEFAULT 70,
  video_quality TEXT NOT NULL DEFAULT 'standard',
  notify_messages INTEGER NOT NULL DEFAULT 1,
  notify_voice INTEGER NOT NULL DEFAULT 1,
  notify_calls INTEGER NOT NULL DEFAULT 1,
  notify_reactions INTEGER NOT NULL DEFAULT 1,
  notify_communities INTEGER NOT NULL DEFAULT 1,
  notify_moments INTEGER NOT NULL DEFAULT 1,
  app_lock_pin_hash TEXT,
  biometric_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS circles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  category TEXT NOT NULL CHECK(category IN ('education', 'technology', 'entrepreneurship', 'culture', 'business', 'wellness', 'community', 'general')),
  accent_color TEXT NOT NULL DEFAULT '#080808',
  privacy TEXT NOT NULL DEFAULT 'private' CHECK(privacy IN ('private', 'hidden', 'discoverable')),
  created_by TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_circles_privacy_created ON circles(privacy, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_circles_created_by ON circles(created_by);

CREATE TABLE IF NOT EXISTS circle_members (
  circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'admin', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY(circle_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_circle_members_user ON circle_members(user_id);

CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(follower_id, following_id)
);
CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows(following_id);

CREATE TABLE IF NOT EXISTS live_sessions (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general' CHECK(category IN (
    'education', 'technology', 'entrepreneurship', 'culture', 'entertainment',
    'business', 'wellness', 'gaming', 'news', 'general'
  )),
  cover_url TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'private')),
  mode TEXT NOT NULL DEFAULT 'solo' CHECK(mode IN ('solo', 'guests')),
  status TEXT NOT NULL DEFAULT 'PREPARING' CHECK(status IN (
    'PREPARING', 'SCHEDULED', 'LIVE', 'PAUSED', 'ENDED', 'CANCELLED'
  )),
  viewer_count INTEGER NOT NULL DEFAULT 0,
  peak_viewer_count INTEGER NOT NULL DEFAULT 0,
  provider_name TEXT NOT NULL DEFAULT 'unconfigured',
  provider_room_name TEXT UNIQUE,
  mic_enabled INTEGER NOT NULL DEFAULT 1,
  camera_enabled INTEGER NOT NULL DEFAULT 1,
  scheduled_for TEXT,
  started_at TEXT,
  ended_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_sessions_status_created ON live_sessions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_sessions_creator ON live_sessions(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_sessions_visibility_status ON live_sessions(visibility, status, viewer_count DESC);

CREATE TABLE IF NOT EXISTS live_participants (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK(role IN ('host', 'cohost', 'guest')),
  status TEXT NOT NULL DEFAULT 'joined' CHECK(status IN ('invited', 'joined', 'left', 'removed')),
  can_publish_audio INTEGER NOT NULL DEFAULT 1,
  can_publish_video INTEGER NOT NULL DEFAULT 1,
  is_muted INTEGER NOT NULL DEFAULT 0,
  is_camera_off INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT,
  left_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(live_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_participants_live_status ON live_participants(live_id, status);
CREATE INDEX IF NOT EXISTS idx_live_participants_user ON live_participants(user_id, status);

CREATE TABLE IF NOT EXISTS live_invitations (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  inviter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  invitee_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK(role IN ('cohost', 'guest')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  can_publish_audio INTEGER NOT NULL DEFAULT 1,
  can_publish_video INTEGER NOT NULL DEFAULT 1,
  message TEXT,
  responded_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_invitations_live ON live_invitations(live_id, status);
CREATE INDEX IF NOT EXISTS idx_live_invitations_invitee ON live_invitations(invitee_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS live_comments (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_comments_live_created ON live_comments(live_id, created_at ASC);

CREATE TABLE IF NOT EXISTS live_reactions (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_reactions_live_created ON live_reactions(live_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_viewers (
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL,
  last_heartbeat_at TEXT NOT NULL,
  left_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(live_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_viewers_active ON live_viewers(live_id, is_active);

CREATE TABLE IF NOT EXISTS live_reports (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reported_user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'reviewed', 'dismissed', 'actioned')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_reports_live ON live_reports(live_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_schedules (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL UNIQUE REFERENCES live_sessions(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  scheduled_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  reminder_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK(status IN ('upcoming', 'started', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_schedules_status_time ON live_schedules(status, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS live_schedule_reminders (
  schedule_id TEXT NOT NULL REFERENCES live_schedules(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(schedule_id, user_id)
);

CREATE TABLE IF NOT EXISTS live_recordings (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  storage_path TEXT,
  playback_url TEXT,
  duration_sec INTEGER,
  size_bytes INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'ready', 'failed')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public', 'private')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_recordings_live ON live_recordings(live_id);

CREATE TABLE IF NOT EXISTS live_stories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  media_url TEXT,
  media_type TEXT NOT NULL DEFAULT 'image' CHECK(media_type IN ('image', 'video', 'text')),
  caption TEXT NOT NULL DEFAULT '',
  bg_style TEXT NOT NULL DEFAULT 'noir',
  likes_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_stories_expires ON live_stories(expires_at DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_stories_user ON live_stories(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_story_views (
  story_id TEXT NOT NULL REFERENCES live_stories(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  viewed_at TEXT NOT NULL,
  PRIMARY KEY(story_id, user_id)
);

CREATE TABLE IF NOT EXISTS live_story_likes (
  story_id TEXT NOT NULL REFERENCES live_stories(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(story_id, user_id)
);

CREATE TABLE IF NOT EXISTS live_cheers (
  id TEXT PRIMARY KEY,
  live_id TEXT NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 10,
  label TEXT NOT NULL DEFAULT '★',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_cheers_live ON live_cheers(live_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_cheers_recipient ON live_cheers(recipient_id);

CREATE TABLE IF NOT EXISTS connection_requests (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'cancelled')),
  responded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_conn_req_recipient ON connection_requests(recipient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conn_req_sender ON connection_requests(sender_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_conn_req_unique_pending ON connection_requests(sender_id, recipient_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS stored_files (
  file_name TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'chat-media',
  storage_path TEXT,
  owner_id TEXT,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stored_files_owner ON stored_files(owner_id, created_at DESC);
`);

const profileCols = db.prepare('PRAGMA table_info(profiles)').all() as Array<{ name: string }>;
if (!profileCols.some((c) => c.name === 'birth_date')) {
  db.exec('ALTER TABLE profiles ADD COLUMN birth_date TEXT;');
}
if (!profileCols.some((c) => c.name === 'blou_id')) {
  db.exec('ALTER TABLE profiles ADD COLUMN blou_id TEXT;');
}
if (!profileCols.some((c) => c.name === 'avatar_storage_path')) {
  db.exec('ALTER TABLE profiles ADD COLUMN avatar_storage_path TEXT;');
}
if (!profileCols.some((c) => c.name === 'avatar_storage_path')) {
  db.exec('ALTER TABLE profiles ADD COLUMN avatar_storage_path TEXT;');
}

const settingsCols = db.prepare('PRAGMA table_info(user_settings)').all() as Array<{ name: string }>;
if (!settingsCols.some((c) => c.name === 'biometric_enabled')) {
  db.exec('ALTER TABLE user_settings ADD COLUMN biometric_enabled INTEGER NOT NULL DEFAULT 0;');
}

const attachmentCols = db.prepare('PRAGMA table_info(attachments)').all() as Array<{ name: string }>;
if (!attachmentCols.some((c) => c.name === 'storage_path')) {
  db.exec('ALTER TABLE attachments ADD COLUMN storage_path TEXT;');
}

function createRandomBlouIdCandidate(): string {
  return `BLOU-${crypto.randomInt(100000, 1000000)}`;
}

const missingBlouIds = db
  .prepare("SELECT id FROM profiles WHERE blou_id IS NULL OR TRIM(blou_id) = ''")
  .all() as Array<{ id: string }>;
if (missingBlouIds.length > 0) {
  db.exec('BEGIN');
  try {
    const checkExists = db.prepare('SELECT 1 FROM profiles WHERE UPPER(blou_id) = UPPER(?)');
    const setBlouId = db.prepare('UPDATE profiles SET blou_id = ? WHERE id = ?');
    for (const row of missingBlouIds) {
      let candidate = createRandomBlouIdCandidate();
      while (checkExists.get(candidate)) {
        candidate = createRandomBlouIdCandidate();
      }
      setBlouId.run(candidate, row.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_blou_id ON profiles(blou_id) WHERE blou_id IS NOT NULL;');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_blou_id_ci ON profiles(UPPER(blou_id)) WHERE blou_id IS NOT NULL;');

