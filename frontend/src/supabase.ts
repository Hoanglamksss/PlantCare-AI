import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export class SupabaseSetupError extends Error {}

type CachedClient = {
  url: string;
  publishableKey: string;
  client: SupabaseClient;
};

const clients = new Map<string, CachedClient>();

export function getSupabaseClient(plantCareAccountId: string): SupabaseClient {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) {
    throw new SupabaseSetupError('Chưa cấu hình URL và publishable key của Supabase cho chatbot.');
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

  const cached = clients.get(plantCareAccountId);
  if (cached?.url === url && cached.publishableKey === publishableKey) return cached.client;

  try {
    const client = createClient(url, publishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
        storageKey: `plantcare-chat-auth-${plantCareAccountId}`,
      },
    });
    clients.set(plantCareAccountId, { url, publishableKey, client });
    return client;
  } catch {
    throw new SupabaseSetupError('Không thể khởi tạo kết nối Supabase. Hãy kiểm tra cấu hình frontend.');
  }
}
