import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export class SupabaseSetupError extends Error {}
export class SupabaseSessionError extends Error {}

let cached: { url: string; publishableKey: string; client: SupabaseClient } | undefined;
let refreshInFlight: Promise<string> | undefined;
let signOutInFlight: Promise<void> | undefined;

export function getSupabaseClient(): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) {
    throw new SupabaseSetupError('Chưa cấu hình URL và publishable key của Supabase.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new SupabaseSetupError('URL Supabase không hợp lệ.');
  }
  const localHttp = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname);
  if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && localHttp)) {
    throw new SupabaseSetupError('Supabase cần dùng HTTPS.');
  }
  if (parsedUrl.pathname !== '/' || parsedUrl.search || parsedUrl.hash || parsedUrl.username || parsedUrl.password) {
    throw new SupabaseSetupError('URL Supabase phải là địa chỉ gốc của dự án.');
  }
  if (cached?.url === parsedUrl.origin && cached.publishableKey === publishableKey) return cached.client;

  const client = createClient(parsedUrl.origin, publishableKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
      storageKey: 'plantcare-auth',
    },
  });
  cached = { url: parsedUrl.origin, publishableKey, client };
  return client;
}

export async function freshAccessToken(): Promise<string | null> {
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error('Không thể kiểm tra phiên đăng nhập Supabase.');
  if (!data.session) return null;

  if ((data.session.expires_at ?? 0) <= Math.floor(Date.now() / 1000) + 30) {
    return refreshAccessToken();
  }
  return data.session.access_token;
}

export async function refreshAccessToken(client = getSupabaseClient()): Promise<string> {
  if (refreshInFlight) return refreshInFlight;
  const refresh = (async () => {
    const { data, error } = await client.auth.refreshSession();
    if (error || !data.session) {
      await clearLocalSession(client);
      throw new SupabaseSessionError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    return data.session.access_token;
  })();
  refreshInFlight = refresh;
  try {
    return await refresh;
  } finally {
    if (refreshInFlight === refresh) refreshInFlight = undefined;
  }
}

export async function clearLocalSession(client = getSupabaseClient()): Promise<void> {
  if (!signOutInFlight) {
    const signOut = client.auth.signOut({ scope: 'local' }).then(({ error }) => {
      if (error) throw new SupabaseSessionError('Không thể xóa phiên cũ. Vui lòng đăng xuất rồi đăng nhập lại.');
    });
    signOutInFlight = signOut;
  }
  const signOut = signOutInFlight;
  try {
    await signOut;
  } finally {
    if (signOutInFlight === signOut) signOutInFlight = undefined;
  }
}
