import type { SupabaseClient } from '@supabase/supabase-js';
import { clearLocalSession, freshAccessToken, refreshAccessToken, SupabaseSessionError } from './supabase';
import type { AiScanAnalysis } from './api';

export type ChatSource = { n: number; title: string; url: string | null };
export type ChatImage = { mimeType: 'image/jpeg'; data: string };
export type ChatRequest = {
  message: string;
  conversationId?: string;
  image?: ChatImage;
  lat?: number;
  lon?: number;
  plantId?: string;
};
export type CarePlanSuggestion = {
  title: string;
  activity: 'watering' | 'fertilizing' | 'observation' | 'pruning' | 'repotting' | 'rotation' | 'misting' | 'custom';
  date: string;
  note: string;
};
export type ChatFailureKind = 'auth' | 'rate_limit' | 'unavailable' | 'validation' | 'network' | 'unknown';

export class ChatApiError extends Error {
  constructor(message: string, public readonly kind: ChatFailureKind, public readonly status?: number) {
    super(message);
  }
}

export type PlantScanRequest = {
  image: ChatImage;
  speciesCode: string;
  plantId?: string;
};

type StreamHandlers = {
  onConversationId: (id: string, sources: ChatSource[]) => void;
  onToken: (text: string) => void;
  onDone: (messageId: string) => void;
};

type ApiOptions = { signal?: AbortSignal };

function apiBaseUrl() {
  const raw = import.meta.env.VITE_CHAT_API_BASE_URL?.trim();
  if (!raw) throw new ChatApiError('Chưa cấu hình URL backend chatbot.', 'unknown');
  try {
    const url = new URL(raw);
    const localHttp = import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHttp)) {
      throw new Error('https_required');
    }
    return url.toString().replace(/\/+$/, '');
  } catch {
    throw new ChatApiError('URL backend chatbot không hợp lệ hoặc chưa dùng HTTPS.', 'unknown');
  }
}

async function accessToken() {
  let token: string | null;
  try {
    token = await freshAccessToken();
  } catch (error) {
    if (error instanceof SupabaseSessionError) {
      throw new ChatApiError(error.message, 'auth', 401);
    }
    throw error;
  }
  if (!token) {
    throw new ChatApiError('Phiên Supabase đã hết hạn. Hãy đăng nhập lại để tiếp tục.', 'auth', 401);
  }
  return token;
}

async function fetchAuthorized(
  client: SupabaseClient,
  path: string,
  body: Record<string, unknown>,
  accept: string,
  signal?: AbortSignal,
) {
  const url = `${apiBaseUrl()}${path}`;
  const makeRequest = (token: string) => fetch(url, {
    method: 'POST',
    headers: {
      Accept: accept,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    credentials: 'omit',
    cache: 'no-store',
    signal,
  });

  let response = await makeRequest(await accessToken());
  if (response.status === 401) {
    try {
      response = await makeRequest(await refreshAccessToken(client));
    } catch (error) {
      if (error instanceof SupabaseSessionError) {
        throw new ChatApiError(error.message, 'auth', 401);
      }
      throw error;
    }
    if (response.status === 401) {
      try {
        await clearLocalSession(client);
      } catch (error) {
        if (error instanceof SupabaseSessionError) {
          throw new ChatApiError(error.message, 'auth', 401);
        }
        throw error;
      }
    }
  }
  return response;
}

async function responseError(response: Response): Promise<ChatApiError> {
  let detail = '';
  try {
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
      detail = data.error;
    }
  } catch {
    detail = '';
  }
  if (response.status === 401) return new ChatApiError('Phiên Supabase đã hết hạn. Hãy đăng nhập lại để tiếp tục.', 'auth', 401);
  if (response.status === 400) return new ChatApiError(detail || 'Nội dung gửi chưa hợp lệ. Hãy kiểm tra rồi thử lại.', 'validation', 400);
  if (response.status === 429) return new ChatApiError('Bạn gửi quá nhanh, chờ một lát rồi thử lại.', 'rate_limit', 429);
  if (response.status === 503) return new ChatApiError(detail || 'Hệ thống đang bận. Hãy thử lại sau ít phút.', 'unavailable', 503);
  return new ChatApiError(detail || `Backend chatbot trả về lỗi HTTP ${response.status}.`, 'unknown', response.status);
}

function parseEvent(block: string, handlers: StreamHandlers) {
  const data = block.split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n');
  if (!data) return false;

  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    throw new ChatApiError('Dữ liệu trả về từ chatbot không đúng định dạng.', 'unknown');
  }
  if (!event || typeof event !== 'object') {
    throw new ChatApiError('Dữ liệu trả về từ chatbot không đúng định dạng.', 'unknown');
  }
  const value = event as Record<string, unknown>;
  if (typeof value.error === 'string') throw new ChatApiError(value.error, 'unavailable');
  if (typeof value.conversationId === 'string') {
    const sources = Array.isArray(value.sources) ? value.sources.flatMap((source): ChatSource[] => {
      if (!source || typeof source !== 'object') return [];
      const item = source as Record<string, unknown>;
      if (typeof item.n !== 'number' || typeof item.title !== 'string') return [];
      return [{
        n: item.n,
        title: item.title,
        url: typeof item.url === 'string' ? item.url : null,
      }];
    }) : [];
    handlers.onConversationId(value.conversationId, sources);
    return false;
  }
  if (typeof value.t === 'string') {
    handlers.onToken(value.t);
    return false;
  }
  if (value.done === true && typeof value.messageId === 'string') {
    handlers.onDone(value.messageId);
    return true;
  }
  throw new ChatApiError('Chatbot kết thúc bằng một sự kiện không hợp lệ.', 'unknown');
}

export async function streamChat(
  client: SupabaseClient,
  request: ChatRequest,
  handlers: StreamHandlers,
  options: ApiOptions = {},
) {
  let response: Response;
  try {
    response = await fetchAuthorized(client, '/api/chat', request, 'text/event-stream', options.signal);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error instanceof ChatApiError) throw error;
    throw new ChatApiError('Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'network');
  }

  if (!response.ok) throw await responseError(response);
  if (!response.body) throw new ChatApiError('Máy chủ không mở được luồng trả lời.', 'unavailable');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator >= 0) {
        const block = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        completed = parseEvent(block, handlers) || completed;
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) completed = parseEvent(buffer, handlers) || completed;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error instanceof ChatApiError) throw error;
    throw new ChatApiError('Luồng trả lời bị gián đoạn. Hãy kiểm tra mạng rồi thử lại.', 'network');
  } finally {
    reader.releaseLock();
  }
  if (!completed) throw new ChatApiError('Luồng trả lời kết thúc bất ngờ. Hãy thử gửi lại.', 'unavailable');
}

function isAiScanAnalysis(value: unknown): value is AiScanAnalysis {
  if (!value || typeof value !== 'object') return false;
  const analysis = value as Record<string, unknown>;
  return typeof analysis.suspectedDisease === 'string'
    && ['cao', 'trung bình', 'thấp'].includes(String(analysis.confidence))
    && Array.isArray(analysis.symptomsObserved)
    && analysis.symptomsObserved.every((item) => typeof item === 'string')
    && Array.isArray(analysis.treatmentSteps)
    && analysis.treatmentSteps.every((item) => typeof item === 'string')
    && typeof analysis.consultAgronomistWhen === 'string';
}

export async function analyzePlantImage(client: SupabaseClient, request: PlantScanRequest, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetchAuthorized(client, '/api/scan', request, 'application/json', signal);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ChatApiError) throw error;
    throw new ChatApiError('Không kết nối được tới máy chủ phân tích ảnh. Hãy thử lại.', 'network');
  }
  if (!response.ok) throw await responseError(response);
  const data: unknown = await response.json().catch(() => null);
  if (!isAiScanAnalysis(data)) {
    throw new ChatApiError('Máy chủ phân tích ảnh trả về kết quả không hợp lệ.', 'unknown', response.status);
  }
  return data;
}

export function wakeChatService() {
  let url: string;
  try {
    url = `${apiBaseUrl()}/`;
  } catch (error) {
    console.warn('[chatbot] background wake-up unavailable:', error instanceof Error ? error.message : 'invalid configuration');
    return;
  }
  void fetch(url, { method: 'GET', mode: 'no-cors', credentials: 'omit', cache: 'no-store' })
    .catch((error: unknown) => {
      console.warn('[chatbot] background wake-up failed:', error instanceof Error ? error.message : 'network error');
    });
}

async function postJson<T>(
  client: SupabaseClient,
  path: string,
  body: Record<string, unknown>,
  options: ApiOptions = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetchAuthorized(client, path, body, 'application/json', options.signal);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error instanceof ChatApiError) throw error;
    throw new ChatApiError('Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.', 'network');
  }
  if (!response.ok) throw await responseError(response);
  try {
    return await response.json() as T;
  } catch {
    throw new ChatApiError('Máy chủ trả về dữ liệu không hợp lệ.', 'unknown');
  }
}

export function sendFeedback(client: SupabaseClient, messageId: string, rating: 1 | -1) {
  return postJson<{ ok: true }>(client, '/api/feedback', { messageId, rating });
}

const careActivities = ['watering', 'fertilizing', 'observation', 'pruning', 'repotting', 'rotation', 'misting', 'custom'];

function isCarePlanSuggestion(value: unknown): value is CarePlanSuggestion {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.title === 'string'
    && item.title.trim().length > 0
    && careActivities.includes(String(item.activity))
    && typeof item.date === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
    && typeof item.note === 'string';
}

export async function generateCarePlan(
  client: SupabaseClient,
  plantId: string,
  position?: { lat: number; lon: number },
) {
  const response = await postJson<{ plantName?: unknown; items?: unknown }>(client, '/api/schedule', {
    plantId,
    ...(position ? { lat: position.lat, lon: position.lon } : {}),
  });
  if (!Array.isArray(response.items) || response.items.length === 0 || !response.items.every(isCarePlanSuggestion)) {
    throw new ChatApiError('Chatbot trả về bản xem trước lịch không hợp lệ. Không có lịch nào được lưu.', 'unknown');
  }
  return response.items;
}
