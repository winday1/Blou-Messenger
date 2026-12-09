import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export interface AuthRequest extends Request {
  userId?: string;
  deviceId?: string;
}

export const SPECIAL_SYMBOLS_LIST = ['@', '#', '$', '%', '&', '!', '*', '?', '_', '-'];
export const SPECIAL_SYMBOLS_REGEX = /[@#$%&!*?_\-]/;

export interface PasswordValidationResult {
  isValid: boolean;
  hasMinLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  error?: string;
}

export function validatePasswordRequirements(password: unknown): PasswordValidationResult {
  const p = typeof password === 'string' ? password : '';
  const hasMinLength = p.length >= 8;
  const hasUppercase = /[A-Z]/.test(p);
  const hasLowercase = /[a-z]/.test(p);
  const hasNumber = /[0-9]/.test(p);
  const hasSpecial = SPECIAL_SYMBOLS_REGEX.test(p);

  const isValid = hasMinLength && hasUppercase && hasLowercase && hasNumber && hasSpecial;

  let error: string | undefined;
  if (!p) {
    error = 'Le mot de passe est obligatoire.';
  } else if (!hasMinLength) {
    error = 'Le mot de passe doit contenir au moins 8 caractères.';
  } else if (!hasUppercase) {
    error = 'Le mot de passe doit contenir au moins une lettre majuscule (A-Z).';
  } else if (!hasLowercase) {
    error = 'Le mot de passe doit contenir au moins une lettre minuscule (a-z).';
  } else if (!hasNumber) {
    error = 'Le mot de passe doit contenir au moins un chiffre (0-9).';
  } else if (!hasSpecial) {
    error = 'Le mot de passe doit obligatoirement contenir au moins un symbole spécial parmi : @ # $ % & ! * ? _ -';
  }

  return {
    isValid,
    hasMinLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    error,
  };
}

export function hashPassword(password: string, existingSalt?: string) {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSixDigitCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function createSession(userId: string, deviceName: string, platform: string): { token: string; deviceId: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const deviceId = crypto.randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  db.prepare(
    'INSERT INTO user_devices (id, user_id, device_name, platform, last_active_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(deviceId, userId, deviceName.slice(0, 120), platform.slice(0, 60), now.toISOString(), now.toISOString());

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, deviceId, now.toISOString(), expires.toISOString());

  return { token, deviceId };
}

export function verifySessionToken(token: string): { userId: string; deviceId: string } | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.user_id, s.device_id, s.expires_at, u.email_verified
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as { user_id: string; device_id: string; expires_at: string; email_verified: number } | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (!row.email_verified) return null;
  db.prepare('UPDATE user_devices SET last_active_at = ? WHERE id = ?').run(new Date().toISOString(), row.device_id);
  return { userId: row.user_id, deviceId: row.device_id };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentification requise.' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const verified = verifySessionToken(token);
  if (!verified) {
    return res.status(401).json({ error: 'Session invalide ou expirée.' });
  }
  req.userId = verified.userId;
  req.deviceId = verified.deviceId;
  next();
}
