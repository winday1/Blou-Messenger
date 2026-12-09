import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import multer from 'multer';

export const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const allowedMimePrefixes = [
  'image/',
  'video/',
  'audio/',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument',
];

export function normalizeMediaMime(rawMime: string, fileName?: string): string {
  const clean = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const ext = path.extname(fileName || '').toLowerCase();

  if (clean === 'audio/x-m4a' || clean === 'audio/m4a' || ext === '.m4a') {
    return 'audio/mp4';
  }
  if (clean === 'audio/opus' || ext === '.opus') {
    return 'audio/ogg';
  }
  if (ext === '.webm' && (!clean || clean === 'video/webm' || clean === 'application/octet-stream')) {
    return clean === 'video/webm' ? 'video/webm' : 'audio/webm';
  }
  if (ext === '.mp3' && !clean) return 'audio/mpeg';
  if (ext === '.wav' && !clean) return 'audio/wav';
  if (ext === '.ogg' && !clean) return 'audio/ogg';
  if (ext === '.aac' && !clean) return 'audio/aac';
  if (ext === '.mp4' && clean.startsWith('audio/')) return 'audio/mp4';

  return clean || 'application/octet-stream';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    let ext = path
      .extname(file.originalname)
      .replace(/[^a-zA-Z0-9.]/g, '')
      .slice(0, 10)
      .toLowerCase();
    const cleanMime = normalizeMediaMime(file.mimetype, file.originalname);
    if (!ext) {
      if (cleanMime === 'audio/mp4') ext = '.m4a';
      else if (cleanMime === 'audio/ogg') ext = '.ogg';
      else if (cleanMime === 'audio/mpeg') ext = '.mp3';
      else if (cleanMime === 'audio/wav') ext = '.wav';
      else if (cleanMime.startsWith('audio/')) ext = '.webm';
    }
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB max
  },
  fileFilter: (_req, file, cb) => {
    const cleanMime = normalizeMediaMime(file.mimetype, file.originalname);
    const allowed = allowedMimePrefixes.some((p) => cleanMime.startsWith(p));
    if (!allowed || cleanMime === 'image/svg+xml') {
      cb(new Error('Type de fichier non autorisé.'));
      return;
    }
    cb(null, true);
  },
});

export function resolveSafeUploadPath(fileName: string): string | null {
  const safeBase = path.basename(fileName);
  if (!safeBase || safeBase === '.' || safeBase === '..') return null;
  const resolved = path.resolve(uploadsDir, safeBase);
  if (!resolved.startsWith(uploadsDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function buildSafeUploadWritePath(fileName: string): string | null {
  const safeBase = path.basename(fileName);
  if (!safeBase || safeBase === '.' || safeBase === '..') return null;
  const resolved = path.resolve(uploadsDir, safeBase);
  if (!resolved.startsWith(uploadsDir + path.sep)) return null;
  return resolved;
}

export function resolveServedMimeType(fileName: string, dbMimeType?: string | null): string {
  const cleanDb = dbMimeType ? normalizeMediaMime(dbMimeType, fileName) : '';
  if (cleanDb && cleanDb !== 'application/octet-stream') {
    return cleanDb;
  }
  const ext = path.extname(fileName).toLowerCase();
  switch (ext) {
    case '.webm':
      return 'audio/webm';
    case '.m4a':
      return 'audio/mp4';
    case '.mp4':
      return 'video/mp4';
    case '.ogg':
    case '.opus':
      return 'audio/ogg';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.aac':
      return 'audio/aac';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

export function serveFileWithByteRanges(
  req: Request,
  res: Response,
  filePath: string,
  contentType: string
) {
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  if (req.method === 'HEAD') {
    res.setHeader('Content-Length', String(totalSize));
    return res.status(200).end();
  }

  const rangeHeader = req.headers.range;
  if (rangeHeader && totalSize > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(Number.parseInt(match[2], 10), totalSize - 1) : totalSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    return stream.pipe(res);
  }

  res.status(200);
  res.setHeader('Content-Length', String(totalSize));
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  return stream.pipe(res);
}

import { db } from './db.ts';

export type UploadPurpose = 'avatar' | 'chat' | 'live' | 'circle';

const MAX_DB_BACKUP_BYTES = 16 * 1024 * 1024; // 16 MB durable DB backup limit

function getSupabaseStorageEnv() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://igcjemnfrtrpieiwknhm.supabase.co').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnY2plbW5mcnRycGllaXdrbmhtIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdQiOjE3NDEyNDk3NDgsImV4cCI6MjA1Njg5NTc0OH0.dummy';
  return {
    configured: Boolean(supabaseUrl && serviceKey),
    supabaseUrl,
    serviceKey,
  };
}

async function ensureSupabaseBucket(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
  isPublic = false
): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: bucket, name: bucket, public: isPublic }),
    });
  } catch {
    // ignore if bucket already exists or Storage admin endpoint is unavailable
  }
}

export function resolveBucketForUpload(cleanMime: string, purpose: UploadPurpose = 'chat'): {
  bucket: string;
  isPublic: boolean;
} {
  if (purpose === 'avatar') return { bucket: 'avatars', isPublic: true };
  if (purpose === 'live') return { bucket: 'live-media', isPublic: true };
  if (purpose === 'circle') return { bucket: 'circle-media', isPublic: true };
  if (cleanMime.startsWith('audio/')) return { bucket: 'voice-notes', isPublic: false };
  return { bucket: 'chat-media', isPublic: false };
}

export function buildPermanentAvatarPublicUrl(storagePath: string | null | undefined): string | null {
  if (!storagePath || !storagePath.startsWith('avatars/')) return null;
  const { supabaseUrl } = getSupabaseStorageEnv();
  if (!supabaseUrl) return null;
  return `${supabaseUrl}/storage/v1/object/public/${storagePath}`;
}

export function persistStoredFileBackup(params: {
  fileName: string;
  filePath?: string;
  buffer?: Buffer;
  mimeType: string;
  bucket: string;
  storagePath?: string | null;
  ownerId?: string | null;
}): void {
  try {
    const safeName = path.basename(params.fileName);
    if (!safeName || safeName === '.' || safeName === '..') return;
    const buf = params.buffer ?? (params.filePath ? fs.readFileSync(params.filePath) : null);
    if (!buf || buf.length === 0 || buf.length > MAX_DB_BACKUP_BYTES) return;
    const cleanMime = normalizeMediaMime(params.mimeType, safeName);
    db.prepare(
      `INSERT INTO stored_files (file_name, mime_type, size_bytes, bucket, storage_path, owner_id, data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(file_name) DO UPDATE SET
         mime_type = excluded.mime_type,
         size_bytes = excluded.size_bytes,
         bucket = excluded.bucket,
         storage_path = COALESCE(excluded.storage_path, stored_files.storage_path),
         owner_id = COALESCE(excluded.owner_id, stored_files.owner_id),
         data = excluded.data`
    ).run(
      safeName,
      cleanMime,
      buf.length,
      params.bucket,
      params.storagePath || null,
      params.ownerId || null,
      buf,
      new Date().toISOString()
    );
  } catch {
    // Non-fatal if DB backup fails for oversized files
  }
}

export function getStoredFileBackup(fileName: string): {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bucket: string;
  storagePath: string | null;
  data: Buffer;
} | null {
  const safeName = path.basename(fileName);
  if (!safeName || safeName === '.' || safeName === '..') return null;
  const row = db
    .prepare('SELECT file_name, mime_type, size_bytes, bucket, storage_path, data FROM stored_files WHERE file_name = ?')
    .get(safeName) as
    | {
        file_name: string;
        mime_type: string;
        size_bytes: number;
        bucket: string;
        storage_path: string | null;
        data: Uint8Array;
      }
    | undefined;
  if (!row || !row.data) return null;
  return {
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    bucket: row.bucket,
    storagePath: row.storage_path,
    data: Buffer.from(row.data),
  };
}

export function hasStoredFileBackup(uploadUrlOrName: string): boolean {
  const safeName = path.basename(uploadUrlOrName);
  if (!safeName || safeName === '.' || safeName === '..') return false;
  const row = db.prepare('SELECT 1 FROM stored_files WHERE file_name = ?').get(safeName);
  return Boolean(row);
}

export async function uploadFileToSupabaseStorage(params: {
  filePath: string;
  savedFileName: string;
  mimeType: string;
  userId: string;
  purpose?: UploadPurpose;
}): Promise<{ storagePath: string | null; publicUrl: string | null; bucket: string }> {
  const cleanMime = normalizeMediaMime(params.mimeType, params.savedFileName);
  const { bucket, isPublic } = resolveBucketForUpload(cleanMime, params.purpose || 'chat');
  const { configured, supabaseUrl, serviceKey } = getSupabaseStorageEnv();
  if (!configured) {
    return { storagePath: null, publicUrl: null, bucket };
  }

  const objectPath = `${params.userId}/${path.basename(params.savedFileName)}`;
  const fileBuffer = fs.readFileSync(params.filePath);

  const attemptUpload = async () =>
    fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': cleanMime,
        'x-upsert': 'true',
      },
      body: fileBuffer,
    });

  try {
    let resp = await attemptUpload();
    if (!resp.ok && (resp.status === 400 || resp.status === 404)) {
      await ensureSupabaseBucket(supabaseUrl, serviceKey, bucket, isPublic);
      resp = await attemptUpload();
    }
    if (!resp.ok) return { storagePath: null, publicUrl: null, bucket };
    const storagePath = `${bucket}/${objectPath}`;
    const publicUrl = isPublic ? `${supabaseUrl}/storage/v1/object/public/${storagePath}` : null;
    return { storagePath, publicUrl, bucket };
  } catch {
    return { storagePath: null, publicUrl: null, bucket };
  }
}

export async function uploadBufferToSupabaseAvatar(params: {
  buffer: Buffer;
  savedFileName: string;
  mimeType: string;
  userId: string;
}): Promise<{ storagePath: string | null; publicUrl: string | null }> {
  const { configured, supabaseUrl, serviceKey } = getSupabaseStorageEnv();
  if (!configured) return { storagePath: null, publicUrl: null };
  const cleanMime = normalizeMediaMime(params.mimeType, params.savedFileName);
  const bucket = 'avatars';
  const objectPath = `${params.userId}/${path.basename(params.savedFileName)}`;

  const attemptUpload = async () =>
    fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': cleanMime,
        'x-upsert': 'true',
      },
      body: new Uint8Array(params.buffer),
    });

  try {
    let resp = await attemptUpload();
    if (!resp.ok && (resp.status === 400 || resp.status === 404)) {
      await ensureSupabaseBucket(supabaseUrl, serviceKey, bucket, true);
      resp = await attemptUpload();
    }
    if (!resp.ok) return { storagePath: null, publicUrl: null };
    const storagePath = `${bucket}/${objectPath}`;
    return {
      storagePath,
      publicUrl: `${supabaseUrl}/storage/v1/object/public/${storagePath}`,
    };
  } catch {
    return { storagePath: null, publicUrl: null };
  }
}

export async function fetchFromSupabaseStorage(
  storagePath: string,
  rangeHeader?: string
): Promise<globalThis.Response | null> {
  const { configured, supabaseUrl, serviceKey } = getSupabaseStorageEnv();
  if (!configured || !storagePath) return null;

  const slashIdx = storagePath.indexOf('/');
  if (slashIdx <= 0) return null;
  const bucket = storagePath.slice(0, slashIdx);
  const objectPath = storagePath.slice(slashIdx + 1);
  if (!bucket || !objectPath) return null;

  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  try {
    const resp = await fetch(`${supabaseUrl}/storage/v1/object/authenticated/${bucket}/${objectPath}`, {
      headers,
    });
    if (!resp.ok && resp.status !== 206) return null;
    return resp;
  } catch {
    return null;
  }
}
