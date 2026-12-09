import { Preferences } from '@capacitor/preferences';

const rawBaseUrl = ((import.meta as any).env?.VITE_API_BASE_URL as string || '').trim();
const apiBaseUrl = rawBaseUrl.replace(/\/+$/, '');

let memoryToken: string | null = (() => {
  try {
    return localStorage.getItem('blou_auth_token_sync');
  } catch {
    return null;
  }
})();
let tokenLoaded = true;
const tokenLoadPromise = Preferences.get({ key: 'blou_auth_token' }).then(({ value }) => {
  if (value && !memoryToken) {
    memoryToken = value;
    try { localStorage.setItem('blou_auth_token_sync', value); } catch {}
  }
  tokenLoaded = true;
}).catch(() => {
  tokenLoaded = true;
});

export async function ensureTokenLoaded(): Promise<string | null> {
  if (!tokenLoaded) {
    await tokenLoadPromise;
  }
  return memoryToken;
}

export async function setMemoryAuthToken(token: string | null) {
  memoryToken = token;
  try {
    if (token) {
      localStorage.setItem('blou_auth_token_sync', token);
      await Preferences.set({ key: 'blou_auth_token', value: token });
    } else {
      localStorage.removeItem('blou_auth_token_sync');
      await Preferences.remove({ key: 'blou_auth_token' });
    }
  } catch {
    // ignore in web sandbox if not supported
  }
}

export function getMemoryAuthToken(): string | null {
  return memoryToken;
}

export function getWsUrl(token: string): string {
  if (apiBaseUrl) {
    try {
      const parsed = new URL(apiBaseUrl);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws?token=${encodeURIComponent(token)}`;
    } catch {
      // fallback below
    }
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  let fullUrl = path;
  if (apiBaseUrl && (path.startsWith('/') || !path.startsWith('http'))) {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    fullUrl = `${apiBaseUrl}${cleanPath}`;
  }

  let res: Response;
  try {
    res = await fetch(fullUrl, {
      ...options,
      headers,
    });
  } catch {
    throw new Error('Erreur de connexion réseau. Veuillez vérifier votre connexion.');
  }

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Réponse serveur invalide.' };
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Erreur HTTP ${res.status}`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data as T;
}

export function resolveMediaUrl(url: string): string {
  if (!url) return '';
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  if (apiBaseUrl && url.startsWith('/')) {
    return `${apiBaseUrl}${url}`;
  }
  return url;
}

export async function uploadMediaFile(
  file: File,
  purpose: 'avatar' | 'chat' | 'live' | 'circle' = 'chat'
): Promise<{
  url: string;
  publicUrl?: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string | null;
}> {
  if (!file || file.size <= 0) {
    throw new Error('Le fichier sélectionné est vide.');
  }
  const form = new FormData();
  form.append('file', file, file.name);
  return apiFetch(`/api/upload?purpose=${encodeURIComponent(purpose)}`, {
    method: 'POST',
    body: form,
  });
}
