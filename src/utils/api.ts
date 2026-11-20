const TOKEN_STORAGE_KEY = 'te_auth_token';

let memoryAuthToken: string | null = null;

export function getStoredToken(): string | null {
  if (memoryAuthToken) {
    return memoryAuthToken;
  }
  try {
    const fromSession = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (fromSession) {
      memoryAuthToken = fromSession;
      return fromSession;
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  try {
    const fromLocal = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (fromLocal) {
      memoryAuthToken = fromLocal;
      return fromLocal;
    }
  } catch {
    // Ignore storage access errors in restricted iframes
  }
  return null;
}

export function setStoredToken(token: string | null): void {
  const cleanToken = token && token.trim() ? token.trim() : null;
  memoryAuthToken = cleanToken;

  try {
    if (cleanToken) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, cleanToken);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore sessionStorage restrictions in sandboxed/incognito contexts
  }

  try {
    if (cleanToken) {
      localStorage.setItem(TOKEN_STORAGE_KEY, cleanToken);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage restrictions in sandboxed/incognito contexts
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}
