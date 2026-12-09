import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Where the API lives.
 *  1. EXPO_PUBLIC_API_URL if set.
 *  2. In development on a phone: the same machine that serves the JS bundle,
 *     port 4000. So a phone on your Wi-Fi finds the API with zero config.
 *  3. localhost.
 */
export function resolveApiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, '');
  const hostUri = Constants.expoConfig?.hostUri ?? (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } }).manifest2?.extra?.expoGo?.debuggerHost;
  if (Platform.OS !== 'web' && hostUri) return `http://${hostUri.split(':')[0]}:4000`;
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return 'http://localhost:4000';
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown> | null,
  ) {
    super(message);
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  auth?: boolean;
}

export interface Api {
  baseUrl: string;
  request<T>(path: string, opts?: RequestOptions): Promise<T>;
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
}

/** fetch wrapper: JSON in and out, typed errors, one transparent token refresh on 401. */
export function createApi(baseUrl: string, auth: { token: () => string | null; refresh: () => Promise<boolean> }): Api {
  async function request<T>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
    const token = opts.auth === false ? null : auth.token();
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
        headers: {
          ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      });
    } catch {
      throw new ApiError(0, 'offline', "Can't reach Remote Bites. Check your connection.", null);
    }
    if (res.status === 401 && token && !retried && (await auth.refresh())) {
      return request<T>(path, opts, true);
    }
    const text = await res.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    if (!res.ok) {
      throw new ApiError(res.status, String(json?.error ?? 'error'), String(json?.message ?? 'Something went wrong. Try again.'), json);
    }
    return json as T;
  }
  return {
    baseUrl,
    request,
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  };
}
