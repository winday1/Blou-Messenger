-- =============================================================================
-- BLOU — Additive Non-Destructive Migration (Permanent Messages & Profile Photos)
-- Safe to run on an existing Supabase database: preserves all existing rows & RLS.
-- =============================================================================

-- 1. Track durable Storage object path alongside permanent public avatar URL
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_storage_path TEXT;

-- 2. Ensure avatars bucket exists and remains public for permanent non-expiring URLs
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO UPDATE SET public = true;

-- 3. Add missing member UPDATE policy on conversations (for updated_at bumps) without weakening RLS
DROP POLICY IF EXISTS "conversations_member_update" ON public.conversations;
CREATE POLICY "conversations_member_update" ON public.conversations
  FOR UPDATE TO authenticated
  USING (public.is_conversation_member(id))
  WITH CHECK (public.is_conversation_member(id));

-- 4. Reinforce messages_sender_update with explicit WITH CHECK
DROP POLICY IF EXISTS "messages_sender_update" ON public.messages;
CREATE POLICY "messages_sender_update" ON public.messages
  FOR UPDATE TO authenticated
  USING (auth.uid() = sender_id)
  WITH CHECK (auth.uid() = sender_id);

-- 5. Enable Supabase Realtime publication on messaging & profile tables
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
