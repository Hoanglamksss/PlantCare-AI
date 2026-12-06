import type { SupabaseClient } from '@supabase/supabase-js';
import type { Plant } from './api';

export type Conversation = { id: string; title: string; created_at: string; plant_id: string | null };
export type StoredMessage = {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  has_image: boolean;
  created_at: string;
};
function fail(message: string): never {
  throw new Error(message);
}

export async function listConversations(client: SupabaseClient) {
  const { data, error } = await client.from('conversations')
    .select('id,title,created_at,plant_id')
    .order('created_at', { ascending: false })
    .limit(50)
    .returns<Conversation[]>();
  if (error) fail('Không tải được lịch sử trò chuyện. Hãy thử tải lại.');
  return data ?? [];
}

export async function loadMessages(client: SupabaseClient, conversationId: string) {
  const { data, error } = await client.from('messages')
    .select('id,conversation_id,role,content,has_image,created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .returns<StoredMessage[]>();
  if (error) fail('Không tải được tin nhắn của cuộc trò chuyện này.');
  return data ?? [];
}

async function removeConversationMessages(client: SupabaseClient, conversationIds: string[]) {
  if (!conversationIds.length) return;
  const { count, error: countError } = await client.from('messages')
    .select('id', { count: 'exact', head: true })
    .in('conversation_id', conversationIds);
  if (countError) fail('Không kiểm tra được tin nhắn thuộc lịch sử cần xóa.');
  const { count: deletedCount, error } = await client.from('messages')
    .delete({ count: 'exact' })
    .in('conversation_id', conversationIds);
  if (error || deletedCount !== (count ?? 0)) fail('Không xóa đủ tin nhắn. Hãy kiểm tra quyền Supabase rồi thử lại.');
}

export async function deleteConversation(client: SupabaseClient, conversationId: string) {
  const { data: owned, error: readError } = await client.from('conversations')
    .select('id')
    .eq('id', conversationId)
    .maybeSingle();
  if (readError) fail('Không kiểm tra được cuộc trò chuyện cần xóa.');
  if (!owned) fail('Không tìm thấy cuộc trò chuyện này.');

  await removeConversationMessages(client, [conversationId]);
  const { count, error } = await client.from('conversations')
    .delete({ count: 'exact' })
    .eq('id', conversationId)
  if (error || count !== 1) fail('Không xóa được cuộc trò chuyện. Hãy kiểm tra quyền Supabase rồi thử lại.');
}

export async function deleteAllConversations(client: SupabaseClient) {
  const conversationIds: string[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from('conversations')
      .select('id')
      .order('created_at', { ascending: true })
      .range(offset, offset + 499)
      .returns<{ id: string }[]>();
    if (error) fail('Không tải được toàn bộ lịch sử để xóa.');
    conversationIds.push(...(data ?? []).map(({ id }) => id));
    if (!data || data.length < 500) break;
  }
  if (!conversationIds.length) return 0;

  for (let offset = 0; offset < conversationIds.length; offset += 50) {
    await removeConversationMessages(client, conversationIds.slice(offset, offset + 50));
  }

  let deleted = 0;
  for (let offset = 0; offset < conversationIds.length; offset += 50) {
    const batch = conversationIds.slice(offset, offset + 50);
    const { count, error } = await client.from('conversations')
      .delete({ count: 'exact' })
      .in('id', batch);
    if (error || count !== batch.length) fail('Không xóa đủ lịch sử. Hãy kiểm tra quyền Supabase rồi thử lại.');
    deleted += count;
  }
  return deleted;
}

export async function syncPlant(client: SupabaseClient, plant: Plant) {
  const { data, error: authError } = await client.auth.getUser();
  if (authError || !data.user) {
    fail('Phiên đăng nhập Supabase đã hết hạn. Vui lòng đăng nhập lại để đồng bộ cây.');
  }
  const { error } = await client.from('plants').upsert({
    id: plant.id,
    user_id: data.user.id,
    external_id: plant.id,
    name: plant.nickname,
    species: plant.speciesName,
    location: plant.location,
    planted_at: plant.plantedOn,
    notes: plant.note,
  }, { onConflict: 'user_id,external_id' });
  if (error) fail('Không đồng bộ được cây sang tài khoản Supabase. Hãy kiểm tra quyền truy cập và thử lại.');
}

export async function syncPlantForSchedule(client: SupabaseClient, plant: Plant) {
  await syncPlant(client, plant);
}
