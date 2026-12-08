import crypto from 'node:crypto';
import type { Express } from 'express';
import { type AuthRequest, requireAuth } from './auth.ts';
import { db } from './db.ts';
import { formatProfile, formatSettings, isBlockedBetween, isContact } from './helpers.ts';

export type ConnectionRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface SupabaseCfg {
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceKey: string;
}

export interface ConnectionRouteDeps {
  sendToUser: (userId: string, event: string, payload: unknown) => void;
  createNotification: (userId: string, type: string, title: string, body: string, referenceId?: string) => void;
  getSupabaseConfig: () => SupabaseCfg;
}

async function mirrorConnectionToSupabase(
  cfg: SupabaseCfg,
  method: 'POST' | 'PATCH',
  pathAndQuery: string,
  body: Record<string, unknown>
) {
  if (!cfg.configured || !cfg.supabaseServiceKey) return;
  try {
    await fetch(`${cfg.supabaseUrl}/rest/v1/${pathAndQuery}`, {
      method,
      headers: {
        apikey: cfg.supabaseServiceKey,
        Authorization: `Bearer ${cfg.supabaseServiceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(body),
    });
  } catch {
    // Non-fatal in offline/sandbox environments
  }
}

export function getConnectionStateBetween(viewerId: string, targetId: string) {
  const mutualContact = isContact(viewerId, targetId) && isContact(targetId, viewerId);
  const viewerAddedTarget = isContact(viewerId, targetId);
  const targetAddedViewer = isContact(targetId, viewerId);

  const latestReq = db
    .prepare(
      `SELECT * FROM connection_requests
       WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(viewerId, targetId, targetId, viewerId) as Record<string, any> | undefined;

  const targetSettings = formatSettings(targetId);
  const blocked = isBlockedBetween(viewerId, targetId);

  let canMessage = !blocked;
  let messageRestrictionReason: string | null = null;
  if (blocked) {
    canMessage = false;
    messageRestrictionReason = 'Conversation inaccessible.';
  } else if (targetSettings.privacyContactMe === 'nobody') {
    canMessage = false;
    messageRestrictionReason = 'Cet utilisateur n’accepte pas de nouveaux messages.';
  } else if (targetSettings.privacyContactMe === 'contacts' && !targetAddedViewer) {
    canMessage = false;
    messageRestrictionReason = 'Acceptez ou établissez une connexion pour discuter avec cette personne.';
  }

  let connectionStatus: 'none' | ConnectionRequestStatus = 'none';
  let direction: 'incoming' | 'outgoing' | null = null;

  if (mutualContact) {
    connectionStatus = 'accepted';
    direction = latestReq ? (latestReq.sender_id === viewerId ? 'outgoing' : 'incoming') : null;
  } else if (latestReq) {
    connectionStatus = latestReq.status as ConnectionRequestStatus;
    direction = latestReq.sender_id === viewerId ? 'outgoing' : 'incoming';
  }

  return {
    isContact: viewerAddedTarget || mutualContact,
    isMutualContact: mutualContact,
    canMessage,
    messageRestrictionReason,
    connection: {
      id: latestReq?.id || null,
      status: connectionStatus,
      direction,
      createdAt: latestReq?.created_at || null,
      respondedAt: latestReq?.responded_at || null,
    },
  };
}

export function enrichUserWithConnection(row: Record<string, any>, viewerId: string) {
  const baseProfile = formatProfile(row, viewerId);
  if (viewerId === row.id) {
    return {
      ...baseProfile,
      isContact: false,
      canMessage: true,
      messageRestrictionReason: null,
      connection: {
        id: null,
        status: 'none' as const,
        direction: null,
        createdAt: null,
        respondedAt: null,
      },
    };
  }
  const state = getConnectionStateBetween(viewerId, row.id);
  return {
    ...baseProfile,
    ...state,
  };
}

function hydrateRequestRow(reqRow: Record<string, any>, viewerId: string) {
  const senderRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(reqRow.sender_id) as Record<string, any> | undefined;
  const recipientRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(reqRow.recipient_id) as Record<string, any> | undefined;
  return {
    id: reqRow.id,
    senderId: reqRow.sender_id,
    recipientId: reqRow.recipient_id,
    status: reqRow.status as ConnectionRequestStatus,
    respondedAt: reqRow.responded_at || null,
    createdAt: reqRow.created_at,
    updatedAt: reqRow.updated_at,
    sender: senderRow ? formatProfile(senderRow, viewerId) : null,
    recipient: recipientRow ? formatProfile(recipientRow, viewerId) : null,
  };
}

export function registerConnectionRoutes(app: Express, deps: ConnectionRouteDeps) {
  const { sendToUser, createNotification, getSupabaseConfig } = deps;

  app.get('/api/connections/requests', requireAuth, (req: AuthRequest, res) => {
    const incomingRows = db
      .prepare(
        `SELECT * FROM connection_requests
         WHERE recipient_id = ? AND status = 'pending'
         ORDER BY created_at DESC LIMIT 50`
      )
      .all(req.userId!) as Record<string, any>[];

    const outgoingRows = db
      .prepare(
        `SELECT * FROM connection_requests
         WHERE sender_id = ? AND status = 'pending'
         ORDER BY created_at DESC LIMIT 50`
      )
      .all(req.userId!) as Record<string, any>[];

    res.json({
      incoming: incomingRows.map((r) => hydrateRequestRow(r, req.userId!)),
      outgoing: outgoingRows.map((r) => hydrateRequestRow(r, req.userId!)),
    });
  });

  app.get('/api/connections/status/:targetUserId', requireAuth, (req: AuthRequest, res) => {
    const targetId = String(req.params.targetUserId || '');
    const target = db.prepare('SELECT id FROM profiles WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    if (targetId === req.userId!) {
      return res.status(400).json({ error: 'Impossible de consulter votre propre statut de connexion.' });
    }
    res.json(getConnectionStateBetween(req.userId!, targetId));
  });

  app.post('/api/connections/requests', requireAuth, async (req: AuthRequest, res) => {
    const recipientId = String(req.body?.recipientId || '').trim();
    if (!recipientId || recipientId === req.userId) {
      return res.status(400).json({ error: 'Destinataire invalide.' });
    }

    const recipientRow = db
      .prepare(
        `SELECT p.* FROM profiles p
         JOIN users u ON u.id = p.id
         WHERE p.id = ? AND u.email_verified = 1`
      )
      .get(recipientId) as Record<string, any> | undefined;

    if (!recipientRow) {
      return res.status(404).json({ error: 'Utilisateur BLOU introuvable.' });
    }

    if (isBlockedBetween(req.userId!, recipientId)) {
      return res.status(403).json({ error: 'Action non autorisée.' });
    }

    if (isContact(req.userId!, recipientId) && isContact(recipientId, req.userId!)) {
      return res.status(409).json({ error: 'Vous êtes déjà connecté avec cet utilisateur.' });
    }

    const pending = db
      .prepare(
        `SELECT * FROM connection_requests
         WHERE status = 'pending'
           AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
         LIMIT 1`
      )
      .get(req.userId!, recipientId, recipientId, req.userId!) as Record<string, any> | undefined;

    if (pending) {
      if (pending.sender_id === req.userId) {
        return res.status(409).json({ error: 'Une demande de connexion est déjà en attente.' });
      }
      return res.status(409).json({
        error: 'Cet utilisateur vous a déjà envoyé une demande de connexion en attente.',
      });
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT INTO connection_requests (id, sender_id, recipient_id, status, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', ?, ?)`
    ).run(id, req.userId!, recipientId, now, now);

    const cfg = getSupabaseConfig();
    await mirrorConnectionToSupabase(cfg, 'POST', 'connection_requests', {
      id,
      sender_id: req.userId!,
      recipient_id: recipientId,
      status: 'pending',
      created_at: now,
      updated_at: now,
    });

    const senderProfile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;
    const senderName = senderProfile
      ? `${senderProfile.first_name} ${senderProfile.last_name}`.trim()
      : 'Un utilisateur BLOU';

    createNotification(
      recipientId,
      'connection_request',
      'Nouvelle demande de connexion',
      `${senderName} (@${senderProfile?.username || 'blou'}) souhaite se connecter avec vous.`,
      senderProfile?.username || id
    );

    const hydratedForRecipient = hydrateRequestRow(
      db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(id) as Record<string, any>,
      recipientId
    );
    const hydratedForSender = hydrateRequestRow(
      db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(id) as Record<string, any>,
      req.userId!
    );

    sendToUser(recipientId, 'connection:request', hydratedForRecipient);
    sendToUser(req.userId!, 'connection:updated', {
      request: hydratedForSender,
      peerId: recipientId,
    });

    res.status(201).json({
      request: hydratedForSender,
      connection: getConnectionStateBetween(req.userId!, recipientId),
    });
  });

  app.post('/api/connections/requests/:id/respond', requireAuth, async (req: AuthRequest, res) => {
    const requestId = String(req.params.id || '');
    const action = req.body?.action === 'accept' ? 'accept' : req.body?.action === 'decline' ? 'decline' : null;
    if (!action) {
      return res.status(400).json({ error: 'Action invalide.' });
    }

    const row = db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(requestId) as
      | Record<string, any>
      | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Demande de connexion introuvable.' });
    }
    if (row.recipient_id !== req.userId) {
      return res.status(403).json({ error: 'Seul le destinataire peut répondre à cette demande.' });
    }
    if (row.status !== 'pending') {
      return res.status(409).json({ error: 'Cette demande a déjà été traitée.' });
    }

    const nextStatus: ConnectionRequestStatus = action === 'accept' ? 'accepted' : 'declined';
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE connection_requests SET status = ?, responded_at = ?, updated_at = ? WHERE id = ?`
      ).run(nextStatus, now, now, requestId);

      if (nextStatus === 'accepted') {
        db.prepare(
          'INSERT OR IGNORE INTO user_contacts (id, user_id, contact_user_id, created_at) VALUES (?, ?, ?, ?)'
        ).run(crypto.randomUUID(), row.sender_id, row.recipient_id, now);
        db.prepare(
          'INSERT OR IGNORE INTO user_contacts (id, user_id, contact_user_id, created_at) VALUES (?, ?, ?, ?)'
        ).run(crypto.randomUUID(), row.recipient_id, row.sender_id, now);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const cfg = getSupabaseConfig();
    await mirrorConnectionToSupabase(cfg, 'PATCH', `connection_requests?id=eq.${encodeURIComponent(requestId)}`, {
      status: nextStatus,
      responded_at: now,
      updated_at: now,
    });

    if (nextStatus === 'accepted') {
      const recipientProfile = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.userId!) as Record<string, any>;
      const recipientName = recipientProfile
        ? `${recipientProfile.first_name} ${recipientProfile.last_name}`.trim()
        : 'Un utilisateur BLOU';

      createNotification(
        row.sender_id,
        'connection_accepted',
        'Connexion acceptée',
        `${recipientName} (@${recipientProfile?.username || 'blou'}) a accepté votre demande de connexion.`,
        recipientProfile?.username || requestId
      );
    }

    const updatedRow = db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(requestId) as Record<string, any>;
    const hydratedForRecipient = hydrateRequestRow(updatedRow, req.userId!);
    const hydratedForSender = hydrateRequestRow(updatedRow, row.sender_id);

    sendToUser(row.sender_id, 'connection:updated', {
      request: hydratedForSender,
      peerId: req.userId!,
    });
    sendToUser(req.userId!, 'connection:updated', {
      request: hydratedForRecipient,
      peerId: row.sender_id,
    });

    res.json({
      request: hydratedForRecipient,
      connection: getConnectionStateBetween(req.userId!, row.sender_id),
    });
  });

  app.post('/api/connections/requests/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    const requestId = String(req.params.id || '');
    const row = db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(requestId) as
      | Record<string, any>
      | undefined;

    if (!row) {
      return res.status(404).json({ error: 'Demande de connexion introuvable.' });
    }
    if (row.sender_id !== req.userId) {
      return res.status(403).json({ error: 'Seul l’expéditeur peut annuler cette demande.' });
    }
    if (row.status !== 'pending') {
      return res.status(409).json({ error: 'Seule une demande en attente peut être annulée.' });
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE connection_requests SET status = 'cancelled', updated_at = ? WHERE id = ?`).run(
      now,
      requestId
    );

    const cfg = getSupabaseConfig();
    await mirrorConnectionToSupabase(cfg, 'PATCH', `connection_requests?id=eq.${encodeURIComponent(requestId)}`, {
      status: 'cancelled',
      updated_at: now,
    });

    const updatedRow = db.prepare('SELECT * FROM connection_requests WHERE id = ?').get(requestId) as Record<string, any>;
    sendToUser(row.recipient_id, 'connection:updated', {
      request: hydrateRequestRow(updatedRow, row.recipient_id),
      peerId: req.userId!,
    });
    sendToUser(req.userId!, 'connection:updated', {
      request: hydrateRequestRow(updatedRow, req.userId!),
      peerId: row.recipient_id,
    });

    res.json({
      request: hydrateRequestRow(updatedRow, req.userId!),
      connection: getConnectionStateBetween(req.userId!, row.recipient_id),
    });
  });
}
