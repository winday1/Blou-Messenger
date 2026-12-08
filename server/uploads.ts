import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

export const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const allowedMimePrefixes = ['image/', 'video/', 'audio/', 'application/pdf', 'text/plain', 'application/msword', 'application/vnd.openxmlformats-officedocument'];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
  },
  fileFilter: (_req, file, cb) => {
    const allowed = allowedMimePrefixes.some((p) => file.mimetype.startsWith(p));
    if (!allowed || file.mimetype === 'image/svg+xml') {
      cb(new Error('Type de fichier non autorisé.'));
      return;
    }
    cb(null, true);
  },
});

export function resolveSafeUploadPath(fileName: string): string | null {
  const safeBase = path.basename(fileName);
  const resolved = path.resolve(uploadsDir, safeBase);
  if (!resolved.startsWith(uploadsDir + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}
