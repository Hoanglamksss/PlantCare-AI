import {upload} from './upload';
import { clearLocalSession, freshAccessToken, refreshAccessToken, SupabaseSessionError, SupabaseSetupError } from './supabase';
export type Session = {
  user: {
    id: string;
    email: string;
    role: 'user' | 'admin';
    emailVerifiedAt: string | null;
  };
};

export type AccountProfile = {
  email: string;
  displayName: string | null;
  phone: string | null;
  avatarUrl: string | null;
};

export type Species = { code: string; name: string };

export const cropLabels = { tomato: 'Cà chua', cucumber: 'Dưa leo', chili: 'Ớt', basil: 'Húng quế', mint: 'Bạc hà' } as const;
export type CropCode = keyof typeof cropLabels;
export function isCropCode(value: string | null): value is CropCode {
  return value !== null && Object.hasOwn(cropLabels, value);
}

export type Scan = {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  speciesCode: string;
  plantId: string | null;
  createdAt: string;
  outcome?: 'healthy' | 'uncertain' | 'disease';
  findings?: { code: string; label: string; detail: string }[];
  possibleCauses?: { label: string; detail: string }[];
  careSteps?: string[];
  recommendation?: string;
  aiAnalysis?: AiScanAnalysis;
  retryable?: boolean;
};

export type AiScanAnalysis = {
  suspectedDisease: string;
  confidence: 'cao' | 'trung bình' | 'thấp';
  symptomsObserved: string[];
  treatmentSteps: string[];
  consultAgronomistWhen: string;
};

export type Plant = {
  id: string;
  speciesCode: string;
  speciesName: string;
  nickname: string;
  location: string | null;
  plantedOn: string | null;
  note: string | null;
  archivedAt: string | null;
};

export const activities = {
  watering: 'Tưới nước',
  fertilizing: 'Bón phân',
  observation: 'Quan sát',
} as const;

export type CareLog = {
  id: string;
  activity: keyof typeof activities;
  note: string | null;
  happenedAt: string;
  photoUrl: string | null;
  photoUrls: string[];
  isJournalNote: boolean;
};

export type Page<T> = { items: T[]; nextCursor: string | null };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly retryAfter?: number,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

type RequestOptions = {
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: Record<string, unknown> | FormData;
  idempotencyKey?: string;
  signal?: AbortSignal;
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, idempotencyKey, signal } = options;
  const headers = new Headers({ Accept: 'application/json' });
  const multipart = body instanceof FormData;
  if (body && !multipart) headers.set('Content-Type', 'application/json');
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);

  let token: string | null;
  try {
    token = await freshAccessToken();
  } catch (error) {
    if (error instanceof SupabaseSetupError) throw error;
    throw new ApiError(401, error instanceof Error ? error.message : 'Phiên đăng nhập đã hết hạn.', 'AUTH_REQUIRED');
  }
  const makeRequest = (accessToken: string | null) => {
    const requestHeaders = new Headers(headers);
    if (accessToken) requestHeaders.set('Authorization', `Bearer ${accessToken}`);
    return multipart
      ? upload(`/api/v1${path}`, method, requestHeaders, body, signal)
      : fetch(`/api/v1${path}`, {
        method,
        body: body ? JSON.stringify(body) : undefined,
        headers: requestHeaders,
        credentials: 'omit',
        cache: 'no-store',
        signal,
      });
  };
  let response = await makeRequest(token);
  if (response.status === 401 && token) {
    try {
      response = await makeRequest(await refreshAccessToken());
    } catch (error) {
      if (error instanceof SupabaseSessionError) {
        throw new ApiError(401, error.message, 'AUTH_REQUIRED');
      }
      throw error;
    }
    if (response.status === 401) {
      try {
        await clearLocalSession();
      } catch (error) {
        throw new ApiError(401, error instanceof Error ? error.message : 'Vui lòng đăng nhập lại.', 'AUTH_REQUIRED');
      }
    }
  }

  if (!response.ok) {
    const error = await response.json().catch(() => null) as { message?: unknown; code?: unknown; requestId?: unknown } | null;
    const message = response.status < 500 && typeof error?.message === 'string'
      ? error.message
      : 'Dịch vụ đang bận. Vui lòng thử lại sau.';
    const code = typeof error?.code === 'string' ? error.code : undefined;
    const seconds = Number(response.headers.get('Retry-After'));
    const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
    const requestId = typeof error?.requestId === 'string' ? error.requestId : undefined;
    throw new ApiError(response.status, message, code, retryAfter, requestId);
  }

  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

export async function requestBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  let token: string | null;
  try {
    token = await freshAccessToken();
  } catch (error) {
    if (error instanceof SupabaseSetupError) throw error;
    throw new ApiError(401, error instanceof Error ? error.message : 'Phiên đăng nhập đã hết hạn.', 'AUTH_REQUIRED');
  }
  const makeRequest = (accessToken: string | null) => fetch(`/api/v1${path}`, {
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
    credentials: 'omit',
    cache: 'no-store',
    signal,
  });
  let response = await makeRequest(token);
  if (response.status === 401 && token) {
    try {
      response = await makeRequest(await refreshAccessToken());
    } catch (error) {
      if (error instanceof SupabaseSessionError) throw new ApiError(401, error.message, 'AUTH_REQUIRED');
      throw error;
    }
    if (response.status === 401) {
      try {
        await clearLocalSession();
      } catch (error) {
        throw new ApiError(401, error instanceof Error ? error.message : 'Vui lòng đăng nhập lại.', 'AUTH_REQUIRED');
      }
    }
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { message?: unknown; code?: unknown; requestId?: unknown } | null;
    const message = response.status < 500 && typeof error?.message === 'string'
      ? error.message
      : 'Dịch vụ đang bận. Vui lòng thử lại sau.';
    throw new ApiError(
      response.status,
      message,
      typeof error?.code === 'string' ? error.code : undefined,
      undefined,
      typeof error?.requestId === 'string' ? error.requestId : undefined,
    );
  }
  return response.blob();
}

export function displayError(error: unknown, onExpired?: () => void) {
  if (error instanceof ApiError) {
    if (error.status === 401) onExpired?.();
    if (error.code === 'EMAIL_DELIVERY_UNAVAILABLE') return 'Chưa gửi được mã xác minh. Vui lòng thử lại sau.';
    return error.message;
  }

  return 'Kết nối bị gián đoạn. Vui lòng thử lại.';
}
