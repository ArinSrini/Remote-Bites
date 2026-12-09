/** Small HTTP helpers shared by the end-to-end suites. */
export const API = process.env.API_URL ?? 'http://localhost:4000';
export const up = await fetch(`${API}/health`).then((r) => r.ok).catch(() => false);

export async function call<T = any>(
  path: string,
  opts: { method?: string; token?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: {
      ...(opts.body ? { 'content-type': 'application/json' } : {}),
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${path}: ${text}`), { status: res.status, body: json });
  return json as T;
}

export async function signIn(email: string): Promise<{ token: string; user: any }> {
  const { devCode } = await call('/auth/otp/request', { body: { email } });
  const { tokens, user } = await call('/auth/otp/verify', { body: { email, code: devCode } });
  return { token: tokens.accessToken, user };
}

export const fails = (p: Promise<unknown>) => p.then(() => null, (e: { status: number; body: any }) => e);
