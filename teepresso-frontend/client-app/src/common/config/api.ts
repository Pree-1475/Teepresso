export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? 'http://localhost:5001/api/v1' : 'https://teepresso-2426456693.asia-south1.run.app/api/v1');

export const CUSTOMER_STORAGE_KEY = 'teepresso_customer_user';
export const CUSTOMER_UNAUTHORIZED_EVENT = 'teepresso:customer-unauthorized';

export function getCustomerToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CUSTOMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' && parsed.token.trim() ? parsed.token : null;
  } catch {
    return null;
  }
}

export function getCustomerAuthHeaders(extraHeaders?: HeadersInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (extraHeaders) {
    new Headers(extraHeaders).forEach((value, key) => {
      result[key] = value;
    });
  }
  const token = getCustomerToken();
  if (token && !result['authorization'] && !result['Authorization']) {
    result['Authorization'] = `Bearer ${token}`;
  }
  return result;
}

export async function customerFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  const token = getCustomerToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401 && typeof window !== 'undefined') {
    try {
      localStorage.removeItem(CUSTOMER_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new CustomEvent(CUSTOMER_UNAUTHORIZED_EVENT));
  }

  return response;
}
