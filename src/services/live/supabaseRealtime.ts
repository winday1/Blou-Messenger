import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { apiFetch } from '../api';

let cachedClient: SupabaseClient | null = null;
let configAttempted = false;

export async function getOptionalSupabaseClient(): Promise<SupabaseClient | null> {
  if (cachedClient) return cachedClient;
  if (configAttempted) return null;
  configAttempted = true;
  try {
    const cfg = await apiFetch<{ configured: boolean; supabaseUrl: string | null; supabaseAnonKey: string | null }>(
      '/api/auth/supabase-config'
    );
    if (cfg.configured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
      cachedClient = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
      return cachedClient;
    }
  } catch {
    // Offline or Supabase not configured
  }
  return null;
}

export interface LiveRealtimeCallbacks {
  onCommentRow?: (row: Record<string, any>) => void;
  onReactionRow?: (row: Record<string, any>) => void;
  onSessionUpdate?: (row: Record<string, any>) => void;
  onParticipantsChange?: () => void;
}

/**
 * Subscribes to Supabase Realtime Postgres Changes for a LIVE session when Supabase is configured.
 * Complements BLOU WebSocket events with idempotent handlers on live_comments, live_reactions,
 * live_sessions, and live_participants.
 */
export function subscribeLiveSupabaseChannel(
  liveId: string,
  callbacks: LiveRealtimeCallbacks
): () => void {
  let active = true;
  let channel: RealtimeChannel | null = null;

  getOptionalSupabaseClient().then((supabase) => {
    if (!supabase || !active) return;

    channel = supabase
      .channel(`blou-live:${liveId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_comments', filter: `live_id=eq.${liveId}` },
        (payload) => {
          if (payload.new && callbacks.onCommentRow) {
            callbacks.onCommentRow(payload.new as Record<string, any>);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'live_reactions', filter: `live_id=eq.${liveId}` },
        (payload) => {
          if (payload.new && callbacks.onReactionRow) {
            callbacks.onReactionRow(payload.new as Record<string, any>);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'live_sessions', filter: `id=eq.${liveId}` },
        (payload) => {
          if (payload.new && callbacks.onSessionUpdate) {
            callbacks.onSessionUpdate(payload.new as Record<string, any>);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_participants', filter: `live_id=eq.${liveId}` },
        () => {
          callbacks.onParticipantsChange?.();
        }
      )
      .subscribe();
  });

  return () => {
    active = false;
    if (channel && cachedClient) {
      cachedClient.removeChannel(channel);
    }
  };
}
