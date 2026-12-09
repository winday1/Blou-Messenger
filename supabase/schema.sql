-- =============================================================================
-- BLOU — Complete Supabase PostgreSQL Schema, Indexes, RLS Policies & Storage
-- Connecter autrement.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  country_code TEXT NOT NULL DEFAULT 'CD',
  city TEXT,
  birth_date DATE,
  bio TEXT DEFAULT '',
  avatar_url TEXT,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_storage_path TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_storage_path TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_ci ON public.profiles (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_profiles_name_trgm ON public.profiles USING gin ((first_name || ' ' || last_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles (phone) WHERE phone IS NOT NULL;

-- 2. USER CONTACTS
CREATE TABLE IF NOT EXISTS public.user_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  contact_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  alias TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, contact_user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_contacts_user ON public.user_contacts (user_id);

-- 3. CONVERSATIONS
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL CHECK (type IN ('direct', 'group', 'channel')),
  title TEXT,
  avatar_url TEXT,
  community_id UUID,
  channel_id UUID,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. CONVERSATION MEMBERS
CREATE TABLE IF NOT EXISTS public.conversation_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_members_user ON public.conversation_members (user_id);
CREATE INDEX IF NOT EXISTS idx_conv_members_conv ON public.conversation_members (conversation_id);

-- 5. MESSAGES
CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_message_id TEXT,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'image', 'video', 'audio', 'document', 'system')),
  content TEXT NOT NULL DEFAULT '',
  reply_to_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  forwarded_from_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  is_edited BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted_for_all BOOLEAN NOT NULL DEFAULT FALSE,
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON public.messages (conversation_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_dedup ON public.messages (sender_id, client_message_id) WHERE client_message_id IS NOT NULL;

-- 6. MESSAGE REACTIONS
CREATE TABLE IF NOT EXISTS public.message_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (message_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_reactions_msg ON public.message_reactions (message_id);

-- 7. MESSAGE RECEIPTS
CREATE TABLE IF NOT EXISTS public.message_receipts (
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('sent', 'delivered', 'read')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

-- 8. ATTACHMENTS
CREATE TABLE IF NOT EXISTS public.attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_path TEXT NOT NULL,
  duration_sec INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_attachments_msg ON public.attachments (message_id);

-- 9. CALLS & 10. CALL PARTICIPANTS
CREATE TABLE IF NOT EXISTS public.calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  initiator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.call_participants (
  call_id UUID NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'joined', 'declined', 'left')),
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  PRIMARY KEY (call_id, user_id)
);

-- 11. MOMENTS & 12. MOMENT VIEWS
CREATE TABLE IF NOT EXISTS public.moments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('image', 'video', 'text')),
  media_url TEXT,
  text_content TEXT,
  caption TEXT,
  music_title TEXT,
  bg_tone TEXT,
  visibility TEXT NOT NULL DEFAULT 'contacts' CHECK (visibility IN ('everyone', 'contacts', 'nobody')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_moments_expires ON public.moments (expires_at DESC);

CREATE TABLE IF NOT EXISTS public.moment_views (
  moment_id UUID NOT NULL REFERENCES public.moments(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (moment_id, viewer_id)
);

-- 13. COMMUNITIES, 14. COMMUNITY MEMBERS, 15. COMMUNITY CHANNELS
CREATE TABLE IF NOT EXISTS public.communities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('education', 'technology', 'entrepreneurship', 'entertainment', 'business', 'general')),
  avatar_url TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.community_members (
  community_id UUID NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  can_post BOOLEAN NOT NULL DEFAULT TRUE,
  can_invite BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.community_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id UUID NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. BLOCKED USERS & 17. USER REPORTS
CREATE TABLE IF NOT EXISTS public.blocked_users (
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS public.user_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  reference_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- 19. USER SETTINGS & 20. USER DEVICES
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
  language TEXT NOT NULL DEFAULT 'fr' CHECK (language IN ('fr', 'en', 'es', 'pt', 'sw')),
  privacy_photo TEXT NOT NULL DEFAULT 'everyone',
  privacy_moments TEXT NOT NULL DEFAULT 'contacts',
  privacy_online TEXT NOT NULL DEFAULT 'everyone',
  privacy_last_seen TEXT NOT NULL DEFAULT 'contacts',
  privacy_group_add TEXT NOT NULL DEFAULT 'everyone',
  privacy_contact_me TEXT NOT NULL DEFAULT 'everyone',
  privacy_phone_search BOOLEAN NOT NULL DEFAULT FALSE,
  blou_connect_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  manual_media_download BOOLEAN NOT NULL DEFAULT FALSE,
  image_compression_quality INTEGER NOT NULL DEFAULT 70,
  video_quality TEXT NOT NULL DEFAULT 'standard',
  notify_messages BOOLEAN NOT NULL DEFAULT TRUE,
  notify_voice BOOLEAN NOT NULL DEFAULT TRUE,
  notify_calls BOOLEAN NOT NULL DEFAULT TRUE,
  notify_reactions BOOLEAN NOT NULL DEFAULT TRUE,
  notify_communities BOOLEAN NOT NULL DEFAULT TRUE,
  notify_moments BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  push_token TEXT,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. BLOU CIRCLES (PUBLICATION COMMUNITIES — NO CHAT)
CREATE TABLE IF NOT EXISTS public.circles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  category TEXT NOT NULL CHECK (category IN ('education', 'technology', 'entrepreneurship', 'culture', 'business', 'wellness', 'community', 'general')),
  accent_color TEXT NOT NULL DEFAULT '#080808',
  privacy TEXT NOT NULL DEFAULT 'private' CHECK (privacy IN ('private', 'hidden', 'discoverable')),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_circles_privacy_created ON public.circles (privacy, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_circles_created_by ON public.circles (created_by);

CREATE TABLE IF NOT EXISTS public.circle_members (
  circle_id UUID NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (circle_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_circle_members_user ON public.circle_members (user_id);

-- =============================================================================
-- HELPER FUNCTIONS & ROW LEVEL SECURITY (RLS)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_conversation_member(conv_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_members
    WHERE conversation_id = conv_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_community_member(comm_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_members
    WHERE community_id = comm_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_circle_member(target_circle_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.circle_members
    WHERE circle_id = target_circle_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_circle_admin(target_circle_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.circle_members
    WHERE circle_id = target_circle_id AND user_id = auth.uid() AND role IN ('owner', 'admin')
  );
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moment_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;

-- Profiles: Authenticated users can discover profiles (email/phone filtered at view/RPC level); owner can update.
CREATE POLICY "profiles_select_auth" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id);

-- Contacts, settings, devices, notifications, blocked_users: strict owner isolation
CREATE POLICY "contacts_own" ON public.user_contacts FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "settings_own" ON public.user_settings FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "devices_own" ON public.user_devices FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "notifications_own" ON public.notifications FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "blocked_own" ON public.blocked_users FOR ALL TO authenticated USING (auth.uid() = blocker_id) WITH CHECK (auth.uid() = blocker_id);
CREATE POLICY "reports_insert_own" ON public.user_reports FOR INSERT TO authenticated WITH CHECK (auth.uid() = reporter_id);

-- Conversations & messages: strict membership gate
CREATE POLICY "conversations_member_select" ON public.conversations FOR SELECT TO authenticated USING (public.is_conversation_member(id));
CREATE POLICY "conversations_auth_insert" ON public.conversations FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "conversations_member_update" ON public.conversations FOR UPDATE TO authenticated USING (public.is_conversation_member(id)) WITH CHECK (public.is_conversation_member(id));
CREATE POLICY "conv_members_select" ON public.conversation_members FOR SELECT TO authenticated USING (public.is_conversation_member(conversation_id));
CREATE POLICY "conv_members_insert" ON public.conversation_members FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id OR public.is_conversation_member(conversation_id));

CREATE POLICY "messages_member_select" ON public.messages FOR SELECT TO authenticated USING (public.is_conversation_member(conversation_id));
CREATE POLICY "messages_member_insert" ON public.messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = sender_id AND public.is_conversation_member(conversation_id));
CREATE POLICY "messages_sender_update" ON public.messages FOR UPDATE TO authenticated USING (auth.uid() = sender_id) WITH CHECK (auth.uid() = sender_id);

CREATE POLICY "reactions_member" ON public.message_reactions FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id)));
CREATE POLICY "receipts_member" ON public.message_receipts FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id)));
CREATE POLICY "attachments_member" ON public.attachments FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND public.is_conversation_member(m.conversation_id)));

-- Calls
CREATE POLICY "calls_member" ON public.calls FOR ALL TO authenticated USING (public.is_conversation_member(conversation_id));
CREATE POLICY "call_parts_member" ON public.call_participants FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.calls c WHERE c.id = call_id AND public.is_conversation_member(c.conversation_id)));

-- Moments
CREATE POLICY "moments_visible" ON public.moments FOR SELECT TO authenticated USING (
  user_id = auth.uid()
  OR (expires_at > NOW() AND (
    visibility = 'everyone'
    OR (visibility = 'contacts' AND EXISTS (SELECT 1 FROM public.user_contacts uc WHERE uc.user_id = moments.user_id AND uc.contact_user_id = auth.uid()))
  ))
);
CREATE POLICY "moments_own_write" ON public.moments FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "moments_own_delete" ON public.moments FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "moment_views_all" ON public.moment_views FOR ALL TO authenticated USING (auth.uid() = viewer_id OR EXISTS (SELECT 1 FROM public.moments m WHERE m.id = moment_id AND m.user_id = auth.uid()));

-- Communities
CREATE POLICY "communities_select" ON public.communities FOR SELECT TO authenticated USING (true);
CREATE POLICY "communities_insert" ON public.communities FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "community_members_select" ON public.community_members FOR SELECT TO authenticated USING (true);
CREATE POLICY "community_channels_select" ON public.community_channels FOR SELECT TO authenticated USING (public.is_community_member(community_id));

-- Circles (Privacy enforced: hidden & private visible only to members/creator; discoverable visible to authenticated users)
CREATE POLICY "circles_select_visible" ON public.circles FOR SELECT TO authenticated USING (
  privacy = 'discoverable'
  OR created_by = auth.uid()
  OR public.is_circle_member(id)
);
CREATE POLICY "circles_insert_own" ON public.circles FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "circles_update_admin" ON public.circles FOR UPDATE TO authenticated USING (created_by = auth.uid() OR public.is_circle_admin(id));
CREATE POLICY "circles_delete_owner" ON public.circles FOR DELETE TO authenticated USING (created_by = auth.uid());

CREATE POLICY "circle_members_select" ON public.circle_members FOR SELECT TO authenticated USING (
  public.is_circle_member(circle_id)
  OR EXISTS (SELECT 1 FROM public.circles c WHERE c.id = circle_id AND c.created_by = auth.uid())
);
CREATE POLICY "circle_members_insert" ON public.circle_members FOR INSERT TO authenticated WITH CHECK (
  (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.circles c WHERE c.id = circle_id AND (c.privacy = 'discoverable' OR c.created_by = auth.uid()))
  )
  OR public.is_circle_admin(circle_id)
);
CREATE POLICY "circle_members_delete" ON public.circle_members FOR DELETE TO authenticated USING (
  (auth.uid() = user_id AND role != 'owner')
  OR public.is_circle_admin(circle_id)
);

-- Storage Buckets
INSERT INTO storage.buckets (id, name, public) VALUES
  ('avatars', 'avatars', true),
  ('chat-media', 'chat-media', false),
  ('moments-media', 'moments-media', false),
  ('community-media', 'community-media', true),
  ('circle-media', 'circle-media', true),
  ('voice-notes', 'voice-notes', false)
ON CONFLICT (id) DO NOTHING;

-- Storage Policies (avatars bucket)
DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "avatars_auth_insert_own" ON storage.objects;
CREATE POLICY "avatars_auth_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_auth_update_own" ON storage.objects;
CREATE POLICY "avatars_auth_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "avatars_auth_delete_own" ON storage.objects;
CREATE POLICY "avatars_auth_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Storage Policies (circle-media bucket)
DROP POLICY IF EXISTS "circle_media_public_read" ON storage.objects;
CREATE POLICY "circle_media_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'circle-media');

DROP POLICY IF EXISTS "circle_media_auth_insert_own" ON storage.objects;
CREATE POLICY "circle_media_auth_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'circle-media' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "circle_media_auth_delete_own" ON storage.objects;
CREATE POLICY "circle_media_auth_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'circle-media' AND (storage.foldername(name))[1] = auth.uid()::text);

-- =============================================================================
-- 22. USER FOLLOWS (CREATOR SUBSCRIPTIONS FOR BLOU LIVE)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.user_follows (
  follower_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CONSTRAINT user_follows_no_self CHECK (follower_id <> following_id)
);
CREATE INDEX IF NOT EXISTS idx_user_follows_following ON public.user_follows (following_id);

-- =============================================================================
-- 23. BLOU LIVE — ARCHITECTURE & TABLES
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.live_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN (
    'education', 'technology', 'entrepreneurship', 'culture', 'entertainment',
    'business', 'wellness', 'gaming', 'news', 'general'
  )),
  cover_url TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  mode TEXT NOT NULL DEFAULT 'solo' CHECK (mode IN ('solo', 'guests')),
  status TEXT NOT NULL DEFAULT 'PREPARING' CHECK (status IN (
    'PREPARING', 'SCHEDULED', 'LIVE', 'PAUSED', 'ENDED', 'CANCELLED'
  )),
  viewer_count INTEGER NOT NULL DEFAULT 0 CHECK (viewer_count >= 0),
  peak_viewer_count INTEGER NOT NULL DEFAULT 0 CHECK (peak_viewer_count >= 0),
  provider_name TEXT NOT NULL DEFAULT 'unconfigured',
  provider_room_name TEXT UNIQUE,
  mic_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  camera_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  scheduled_for TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_sessions_status_created ON public.live_sessions (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_sessions_creator ON public.live_sessions (creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_sessions_visibility_status ON public.live_sessions (visibility, status, viewer_count DESC);
CREATE INDEX IF NOT EXISTS idx_live_sessions_category ON public.live_sessions (category, status);

CREATE TABLE IF NOT EXISTS public.live_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('host', 'cohost', 'guest')),
  status TEXT NOT NULL DEFAULT 'joined' CHECK (status IN ('invited', 'joined', 'left', 'removed')),
  can_publish_audio BOOLEAN NOT NULL DEFAULT TRUE,
  can_publish_video BOOLEAN NOT NULL DEFAULT TRUE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  is_camera_off BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (live_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_participants_live_status ON public.live_participants (live_id, status);
CREATE INDEX IF NOT EXISTS idx_live_participants_user ON public.live_participants (user_id, status);

CREATE TABLE IF NOT EXISTS public.live_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  inviter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invitee_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('cohost', 'guest')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  can_publish_audio BOOLEAN NOT NULL DEFAULT TRUE,
  can_publish_video BOOLEAN NOT NULL DEFAULT TRUE,
  message TEXT,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_invitations_live ON public.live_invitations (live_id, status);
CREATE INDEX IF NOT EXISTS idx_live_invitations_invitee ON public.live_invitations (invitee_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_live_invitations_unique_pending ON public.live_invitations (live_id, invitee_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.live_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
  is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_comments_live_created ON public.live_comments (live_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.live_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL CHECK (reaction IN ('❤️', '🔥', '👏', '😮', '😂', '🙌')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_reactions_live_created ON public.live_reactions (live_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.live_viewers (
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (live_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_live_viewers_active ON public.live_viewers (live_id, is_active);

CREATE TABLE IF NOT EXISTS public.live_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'actioned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_reports_live ON public.live_reports (live_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_reports_reporter ON public.live_reports (reporter_id);

CREATE TABLE IF NOT EXISTS public.live_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL UNIQUE REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scheduled_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  reminder_count INTEGER NOT NULL DEFAULT 0 CHECK (reminder_count >= 0),
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'started', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_schedules_status_time ON public.live_schedules (status, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS public.live_schedule_reminders (
  schedule_id UUID NOT NULL REFERENCES public.live_schedules(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (schedule_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.live_recordings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  live_id UUID NOT NULL REFERENCES public.live_sessions(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_path TEXT,
  playback_url TEXT,
  duration_sec INTEGER CHECK (duration_sec IS NULL OR duration_sec >= 0),
  size_bytes BIGINT CHECK (size_bytes IS NULL OR size_bytes >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_live_recordings_live ON public.live_recordings (live_id);
CREATE INDEX IF NOT EXISTS idx_live_recordings_creator ON public.live_recordings (creator_id, created_at DESC);

-- Helper functions for LIVE RLS
CREATE OR REPLACE FUNCTION public.is_live_host(target_live_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_sessions ls
    WHERE ls.id = target_live_id AND ls.creator_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.live_participants lp
    WHERE lp.live_id = target_live_id
      AND lp.user_id = auth.uid()
      AND lp.role IN ('host', 'cohost')
      AND lp.status = 'joined'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_live(target_live_id UUID)
RETURNS BOOLEAN LANGUAGE SQL SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_sessions ls
    WHERE ls.id = target_live_id
      AND (
        ls.visibility = 'public'
        OR ls.creator_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.live_participants lp
          WHERE lp.live_id = ls.id AND lp.user_id = auth.uid() AND lp.status IN ('invited', 'joined')
        )
        OR EXISTS (
          SELECT 1 FROM public.live_invitations li
          WHERE li.live_id = ls.id AND li.invitee_id = auth.uid() AND li.status IN ('pending', 'accepted')
        )
      )
  );
$$;

ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_viewers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_schedule_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_recordings ENABLE ROW LEVEL SECURITY;

-- Follows
CREATE POLICY "user_follows_select_auth" ON public.user_follows FOR SELECT TO authenticated USING (true);
CREATE POLICY "user_follows_insert_own" ON public.user_follows FOR INSERT TO authenticated WITH CHECK (auth.uid() = follower_id);
CREATE POLICY "user_follows_delete_own" ON public.user_follows FOR DELETE TO authenticated USING (auth.uid() = follower_id);

-- Live Sessions
CREATE POLICY "live_sessions_select" ON public.live_sessions FOR SELECT TO authenticated USING (
  public.can_access_live(id)
);
CREATE POLICY "live_sessions_insert_own" ON public.live_sessions FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = creator_id
);
CREATE POLICY "live_sessions_update_host" ON public.live_sessions FOR UPDATE TO authenticated USING (
  auth.uid() = creator_id
);
CREATE POLICY "live_sessions_delete_host" ON public.live_sessions FOR DELETE TO authenticated USING (
  auth.uid() = creator_id AND status IN ('PREPARING', 'SCHEDULED', 'CANCELLED', 'ENDED')
);

-- Live Participants
CREATE POLICY "live_participants_select" ON public.live_participants FOR SELECT TO authenticated USING (
  public.can_access_live(live_id)
);
CREATE POLICY "live_participants_insert_host_or_invited" ON public.live_participants FOR INSERT TO authenticated WITH CHECK (
  public.is_live_host(live_id)
  OR (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.live_invitations li
      WHERE li.live_id = live_participants.live_id
        AND li.invitee_id = auth.uid()
        AND li.status = 'accepted'
    )
  )
);
CREATE POLICY "live_participants_update_host_or_self" ON public.live_participants FOR UPDATE TO authenticated USING (
  public.is_live_host(live_id) OR auth.uid() = user_id
);
CREATE POLICY "live_participants_delete_host_or_self" ON public.live_participants FOR DELETE TO authenticated USING (
  public.is_live_host(live_id) OR (auth.uid() = user_id AND role <> 'host')
);

-- Live Invitations
CREATE POLICY "live_invitations_select" ON public.live_invitations FOR SELECT TO authenticated USING (
  auth.uid() = invitee_id OR auth.uid() = inviter_id OR public.is_live_host(live_id)
);
CREATE POLICY "live_invitations_insert_host" ON public.live_invitations FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = inviter_id AND public.is_live_host(live_id)
);
CREATE POLICY "live_invitations_update_invitee_or_host" ON public.live_invitations FOR UPDATE TO authenticated USING (
  auth.uid() = invitee_id OR public.is_live_host(live_id)
);

-- Live Comments
CREATE POLICY "live_comments_select" ON public.live_comments FOR SELECT TO authenticated USING (
  public.can_access_live(live_id)
);
CREATE POLICY "live_comments_insert" ON public.live_comments FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = user_id
  AND public.can_access_live(live_id)
  AND EXISTS (
    SELECT 1 FROM public.live_sessions ls
    WHERE ls.id = live_id AND ls.status IN ('LIVE', 'PAUSED')
  )
);
CREATE POLICY "live_comments_update_host_or_author" ON public.live_comments FOR UPDATE TO authenticated USING (
  auth.uid() = user_id OR public.is_live_host(live_id)
);

-- Live Reactions
CREATE POLICY "live_reactions_select" ON public.live_reactions FOR SELECT TO authenticated USING (
  public.can_access_live(live_id)
);
CREATE POLICY "live_reactions_insert" ON public.live_reactions FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = user_id
  AND public.can_access_live(live_id)
  AND EXISTS (
    SELECT 1 FROM public.live_sessions ls
    WHERE ls.id = live_id AND ls.status = 'LIVE'
  )
);

-- Live Viewers
CREATE POLICY "live_viewers_select" ON public.live_viewers FOR SELECT TO authenticated USING (
  public.can_access_live(live_id)
);
CREATE POLICY "live_viewers_insert_own" ON public.live_viewers FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = user_id AND public.can_access_live(live_id)
);
CREATE POLICY "live_viewers_update_own" ON public.live_viewers FOR UPDATE TO authenticated USING (
  auth.uid() = user_id OR public.is_live_host(live_id)
);

-- Live Reports
CREATE POLICY "live_reports_insert_own" ON public.live_reports FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = reporter_id AND public.can_access_live(live_id)
);
CREATE POLICY "live_reports_select_own" ON public.live_reports FOR SELECT TO authenticated USING (
  auth.uid() = reporter_id
);

-- Live Schedules & Reminders
CREATE POLICY "live_schedules_select" ON public.live_schedules FOR SELECT TO authenticated USING (
  public.can_access_live(live_id)
);
CREATE POLICY "live_schedules_manage_host" ON public.live_schedules FOR ALL TO authenticated
  USING (auth.uid() = creator_id)
  WITH CHECK (auth.uid() = creator_id);

CREATE POLICY "live_schedule_reminders_own" ON public.live_schedule_reminders FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Live Recordings
CREATE POLICY "live_recordings_select" ON public.live_recordings FOR SELECT TO authenticated USING (
  auth.uid() = creator_id
  OR (visibility = 'public' AND status = 'ready' AND public.can_access_live(live_id))
);
CREATE POLICY "live_recordings_manage_creator" ON public.live_recordings FOR ALL TO authenticated
  USING (auth.uid() = creator_id)
  WITH CHECK (auth.uid() = creator_id);

-- Live Covers Bucket
INSERT INTO storage.buckets (id, name, public) VALUES
  ('live-media', 'live-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "live_media_public_read" ON storage.objects;
CREATE POLICY "live_media_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'live-media');

DROP POLICY IF EXISTS "live_media_auth_insert_own" ON storage.objects;
CREATE POLICY "live_media_auth_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'live-media' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "live_media_auth_delete_own" ON storage.objects;
CREATE POLICY "live_media_auth_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'live-media' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Supabase Realtime Publication for BLOU LIVE
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_sessions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_participants; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_invitations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_comments; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_viewers; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.live_schedules; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- =============================================================================
-- 24. BLOU CONNECTION REQUESTS (PREVIEW, PRIVACY & MUTUAL ACCEPTANCE)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.connection_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT connection_requests_no_self CHECK (sender_id <> recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_conn_req_recipient ON public.connection_requests (recipient_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_conn_req_sender ON public.connection_requests (sender_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_conn_req_unique_pending
  ON public.connection_requests (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id))
  WHERE status = 'pending';

ALTER TABLE public.connection_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "connection_requests_select_participant" ON public.connection_requests;
CREATE POLICY "connection_requests_select_participant" ON public.connection_requests
  FOR SELECT TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = recipient_id);

DROP POLICY IF EXISTS "connection_requests_insert_sender" ON public.connection_requests;
CREATE POLICY "connection_requests_insert_sender" ON public.connection_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND sender_id <> recipient_id
    AND status = 'pending'
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = recipient_id)
         OR (b.blocker_id = recipient_id AND b.blocked_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "connection_requests_cancel_sender" ON public.connection_requests;
CREATE POLICY "connection_requests_cancel_sender" ON public.connection_requests
  FOR UPDATE TO authenticated
  USING (auth.uid() = sender_id AND status = 'pending')
  WITH CHECK (auth.uid() = sender_id AND status = 'cancelled');

DROP POLICY IF EXISTS "connection_requests_respond_recipient" ON public.connection_requests;
CREATE POLICY "connection_requests_respond_recipient" ON public.connection_requests
  FOR UPDATE TO authenticated
  USING (auth.uid() = recipient_id AND status = 'pending')
  WITH CHECK (auth.uid() = recipient_id AND status IN ('accepted', 'declined'));

DROP POLICY IF EXISTS "connection_requests_delete_sender" ON public.connection_requests;
CREATE POLICY "connection_requests_delete_sender" ON public.connection_requests
  FOR DELETE TO authenticated
  USING (auth.uid() = sender_id);

-- Automatically link both profiles in user_contacts when a connection request is accepted
CREATE OR REPLACE FUNCTION public.handle_connection_request_accepted()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF NEW.status = 'accepted' AND OLD.status = 'pending' THEN
    INSERT INTO public.user_contacts (user_id, contact_user_id)
    VALUES (NEW.sender_id, NEW.recipient_id), (NEW.recipient_id, NEW.sender_id)
    ON CONFLICT (user_id, contact_user_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_connection_request_accepted ON public.connection_requests;
CREATE TRIGGER trg_connection_request_accepted
  AFTER UPDATE ON public.connection_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_connection_request_accepted();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.connection_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- =============================================================================
-- 25. UNIQUE PERMANENT BLOU ID (e.g. BLU-8K29-XP51)
-- =============================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS blou_id TEXT;

DO $$
BEGIN
  ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_blou_id_format;
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_blou_id_format
    CHECK (blou_id IS NULL OR blou_id ~ '^(BLOU-[0-9]{6}|BLOU-[A-Z0-9]{6}|BLU-[A-Z0-9]{4}-[A-Z0-9]{4})$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_blou_id_unique UNIQUE (blou_id);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_blou_id_ci ON public.profiles (UPPER(blou_id));

CREATE OR REPLACE FUNCTION public.generate_unique_blou_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  candidate TEXT;
  num INT;
BEGIN
  LOOP
    num := floor(random() * (999999 - 100000 + 1) + 100000)::INT;
    candidate := 'BLOU-' || num::TEXT;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE UPPER(blou_id) = UPPER(candidate)
    );
  END LOOP;
  RETURN candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_profiles_blou_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.blou_id IS NULL OR btrim(NEW.blou_id) = '' THEN
      NEW.blou_id := public.generate_unique_blou_id();
    ELSE
      NEW.blou_id := UPPER(btrim(NEW.blou_id));
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.blou_id IS NOT NULL AND NEW.blou_id IS DISTINCT FROM OLD.blou_id THEN
      RAISE EXCEPTION 'blou_id is permanent and cannot be modified';
    END IF;
    IF OLD.blou_id IS NULL AND (NEW.blou_id IS NULL OR btrim(NEW.blou_id) = '') THEN
      NEW.blou_id := public.generate_unique_blou_id();
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_blou_id ON public.profiles;
CREATE TRIGGER trg_profiles_blou_id
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profiles_blou_id();

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN SELECT id FROM public.profiles WHERE blou_id IS NULL OR btrim(blou_id) = '' LOOP
    UPDATE public.profiles
    SET blou_id = public.generate_unique_blou_id()
    WHERE id = rec.id AND (blou_id IS NULL OR btrim(blou_id) = '');
  END LOOP;
END $$;

ALTER TABLE public.profiles ALTER COLUMN blou_id SET NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.message_receipts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.attachments; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.message_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.message_receipts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.attachments; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
