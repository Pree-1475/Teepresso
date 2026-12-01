export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? 'http://localhost:5001/api/v1' : 'https://teepresso-2426456693.asia-south1.run.app/api/v1');

export const ADMIN_UNAUTHORIZED_EVENT = 'teepresso:admin-unauthorized';

export interface StoredAdminUser {
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  role: 'admin' | 'manager' | 'editor' | string;
  token: string;
  orgName?: string;
  orgType?: string;
  createdAt?: string;
}

/**
 * Safely reads and parses the stored admin session from localStorage.
 * Returns null if missing or malformed JSON.
 */
export function getStoredAdminUser(): StoredAdminUser | null {
  try {
    const raw = localStorage.getItem('teepresso_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as StoredAdminUser;
  } catch {
    return null;
  }
}

/**
 * Builds request Headers with the stored admin JWT Bearer token when present.
 */
export function getAdminAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  const user = getStoredAdminUser();
  if (user?.token) {
    headers.set('Authorization', `Bearer ${user.token}`);
  }
  return headers;
}

/**
 * Authenticated fetch wrapper for admin API calls.
 * Attaches Bearer JWT and triggers session logout on HTTP 401.
 */
export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = getAdminAuthHeaders(init.headers);
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent(ADMIN_UNAUTHORIZED_EVENT));
  }
  return res;
}
