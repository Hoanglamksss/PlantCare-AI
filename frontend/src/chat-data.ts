import type { SupabaseClient } from '@supabase/supabase-js';
import type { Plant } from './api';

export type Conversation = { id: string; title: string; created_at: string };
export type StoredMessage = {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  has_image: boolean;
  created_at: string;
};
export type Reminder = {
  id: string;
  plant_id: string;
  task: string;
  due_date: string;
  note: string | null;
  done: boolean;
};

function fail(message: string): never {
  throw new Error(message);
}

export async function listConversations(client: SupabaseClient) {
  const { data, error } = await client.from('conversations')
    .select('id,title,created_at')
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

export async function listReminders(client: SupabaseClient) {
  const { data, error } = await client.from('reminders')
    .select('id,plant_id,task,due_date,note,done')
    .order('due_date', { ascending: true })
    .limit(100)
    .returns<Reminder[]>();
  if (error) fail('Không tải được danh sách nhắc việc.');
  return data ?? [];
}

export async function syncPlantForSchedule(client: SupabaseClient, plant: Plant) {
  const { error } = await client.from('plants').upsert({
    id: plant.id,
    name: plant.nickname,
    species: plant.speciesName,
    location: null,
    planted_at: plant.plantedOn,
    notes: plant.note,
  }, { onConflict: 'id' });
  if (error) fail('Không đồng bộ được cây sang tài khoản Supabase. Hãy kiểm tra quyền truy cập và thử lại.');
}

export async function setReminderDone(client: SupabaseClient, reminderId: string, done: boolean) {
  const { error } = await client.from('reminders')
    .update({ done })
    .eq('id', reminderId)
    .select('id')
    .single();
  if (error) fail('Không cập nhật được trạng thái nhắc việc.');
}
