import { Preferences } from '@capacitor/preferences';

const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string || '').trim();
const apiBaseUrl = rawBaseUrl.replace(/\/+$/, '');

let memoryToken: string | null = null;
let tokenLoaded = false;
const tokenLoadPromise = Preferences.get({ key: 'blou_auth_token' }).then(({ value }) => {
  if (value) {
    memoryToken = value;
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
      await Preferences.set({ key: 'blou_auth_token', value: token });
    } else {
      await Preferences.remove({ key: 'blou_auth_token' });
    }
  } catch {
    // ignore in web sandbox if not supported
  }
}

export function getMemoryAuthToken(): string | null {
  return memoryToken;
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

export async function uploadMediaFile(file: File): Promise<{
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}> {
  const form = new FormData();
  form.append('file', file);
  return apiFetch('/api/upload', {
    method: 'POST',
    body: form,
  });
}
