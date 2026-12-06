import { z } from 'zod';
import type { Pool } from 'pg';
import { HttpError } from '../../errors.js';
import { configuredChatModel } from '../chat/model.js';

export const regionSchema = z.enum(['hanoi', 'danang', 'hcm']);
const cities = { hanoi: [21.03, 105.85], danang: [16.05, 108.20], hcm: [10.78, 106.70] };
const weatherTimeoutMs = 8_000;
const openMeteoCacheMs = 15 * 60 * 1000;
const openMeteoCooldownMs = 15 * 60 * 1000;
const metNorwayMinimumCacheMs = 3 * 60 * 60 * 1000;
const metNorwayUserAgent = 'PlantCare-AI/1.0 (+https://github.com/Hoanglamksss/PlantCare-AI/issues)';
const metForecastSchema = z.object({
  properties: z.object({
    timeseries: z.array(z.object({
      time: z.string(),
      data: z.object({
        instant: z.object({ details: z.object({ air_temperature: z.number() }) }),
        next_1_hours: z.object({
          details: z.object({ precipitation_amount: z.number() }),
        }).optional(),
      }),
    })),
  }),
});

export type WeatherProvider = 'open-meteo' | 'met-no';
export type Weather = { temperature: number; rain: number; provider: WeatherProvider };
export type WeatherCacheEntry = Weather & {
  freshUntil: Date;
  lastModified: string | null;
};
export type WeatherCacheStore = {
  get(region: z.infer<typeof regionSchema>, provider: WeatherProvider): Promise<WeatherCacheEntry | undefined>;
  save(region: z.infer<typeof regionSchema>, entry: WeatherCacheEntry): Promise<void>;
  isCoolingDown(provider: WeatherProvider): Promise<boolean>;
  setCooldown(provider: WeatherProvider, blockedUntil: Date): Promise<void>;
  clearCooldown(provider: WeatherProvider): Promise<void>;
};
type CropProfile = { species: string; code: string; plantedOn: string | null };

class WeatherProviderError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null = null) {
    super('weather_provider_error');
  }
}

export function createWeatherCache(pool: Pick<Pool, 'query'>): WeatherCacheStore {
  return {
    async get(region, provider) {
      const { rows: [entry] } = await pool.query<WeatherCacheEntry>(`
        SELECT provider, temperature, rain, fresh_until AS "freshUntil", last_modified AS "lastModified"
        FROM weather_cache WHERE region = $1 AND provider = $2
      `, [region, provider]);
      return entry;
    },
    async save(region, entry) {
      await pool.query(`
        INSERT INTO weather_cache (region, provider, temperature, rain, fresh_until, last_modified)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (region, provider) DO UPDATE SET
          temperature = EXCLUDED.temperature, rain = EXCLUDED.rain,
          fresh_until = EXCLUDED.fresh_until, last_modified = EXCLUDED.last_modified,
          updated_at = clock_timestamp()
      `, [region, entry.provider, entry.temperature, entry.rain, entry.freshUntil, entry.lastModified]);
    },
    async isCoolingDown(provider) {
      const { rows: [row] } = await pool.query<{ active: boolean }>(`
        SELECT blocked_until > clock_timestamp() AS active
        FROM weather_provider_backoff WHERE provider = $1
      `, [provider]);
      return row?.active ?? false;
    },
    async setCooldown(provider, blockedUntil) {
      await pool.query(`
        INSERT INTO weather_provider_backoff (provider, blocked_until) VALUES ($1, $2)
        ON CONFLICT (provider) DO UPDATE SET
          blocked_until = GREATEST(weather_provider_backoff.blocked_until, EXCLUDED.blocked_until)
      `, [provider, blockedUntil]);
    },
    async clearCooldown(provider) {
      await pool.query('DELETE FROM weather_provider_backoff WHERE provider = $1', [provider]);
    },
  };
}

function isTransientWeatherError(error: unknown): boolean {
  return error instanceof TypeError
    || error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)
    || error instanceof WeatherProviderError && error.status >= 500;
}

function weatherFailureReason(error: unknown): string {
  if (error instanceof WeatherProviderError) return `http_${error.status}`;
  if (error instanceof z.ZodError) return 'invalid_payload';
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 'timeout';
  if (error instanceof TypeError) {
    const cause = error.cause;
    if (cause && typeof cause === 'object' && 'code' in cause
      && typeof cause.code === 'string' && /^[A-Z0-9_]+$/.test(cause.code)) {
      return cause.code;
    }
    return 'network_error';
  }
  return 'unknown';
}

function retryAfterDate(retryAfter: string | null, fallbackMs: number): Date {
  const now = Date.now();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const parsed = Number.isFinite(seconds) ? now + Math.max(seconds, 0) * 1000 : Date.parse(retryAfter);
    if (Number.isFinite(parsed) && parsed > now) return new Date(parsed);
  }
  return new Date(now + fallbackMs);
}

function metNorwayFreshUntil(headers: Headers): Date {
  const minimum = Date.now() + metNorwayMinimumCacheMs;
  const expires = headers.get('expires');
  const expiresAt = expires ? Date.parse(expires) : Number.NaN;
  return new Date(Math.max(minimum, Number.isFinite(expiresAt) ? expiresAt : minimum));
}

async function fetchOpenMeteo(region: z.infer<typeof regionSchema>): Promise<WeatherCacheEntry> {
  const [latitude, longitude] = cities[region];
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude), current: 'temperature_2m,precipitation',
  }).toString();
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(weatherTimeoutMs) });
      if (response.status === 429) throw new WeatherProviderError(429, response.headers.get('retry-after'));
      if (!response.ok) throw new WeatherProviderError(response.status);
      const { current } = z.object({
        current: z.object({ temperature_2m: z.number(), precipitation: z.number() }),
      }).parse(await response.json());
      return {
        provider: 'open-meteo',
        temperature: current.temperature_2m,
        rain: current.precipitation,
        freshUntil: new Date(Date.now() + openMeteoCacheMs),
        lastModified: null,
      };
    } catch (error) {
      if (attempt === 0 && isTransientWeatherError(error)) continue;
      throw error;
    }
  }
  throw new Error('open_meteo_retry_exhausted');
}

async function fetchMetNorway(
  region: z.infer<typeof regionSchema>,
  cached: WeatherCacheEntry | undefined,
): Promise<WeatherCacheEntry> {
  const [latitude, longitude] = cities[region];
  const url = new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact');
  url.search = new URLSearchParams({ lat: String(latitude), lon: String(longitude) }).toString();
  const headers = new Headers({ 'User-Agent': metNorwayUserAgent });
  if (cached?.provider === 'met-no' && cached.lastModified) {
    headers.set('If-Modified-Since', cached.lastModified);
  }
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(weatherTimeoutMs) });
  if (response.status === 304) {
    if (cached?.provider !== 'met-no') throw new Error('met_no_not_modified_without_cache');
    return {
      ...cached,
      freshUntil: metNorwayFreshUntil(response.headers),
      lastModified: response.headers.get('last-modified') ?? cached.lastModified,
    };
  }
  if (response.status === 429) throw new WeatherProviderError(429, response.headers.get('retry-after'));
  if (!response.ok) throw new WeatherProviderError(response.status);
  const forecast = metForecastSchema.parse(await response.json());
  const now = Date.now();
  const current = forecast.properties.timeseries
    .filter(item => item.data.next_1_hours && Number.isFinite(Date.parse(item.time)))
    .sort((a, b) => Math.abs(Date.parse(a.time) - now) - Math.abs(Date.parse(b.time) - now))[0];
  if (!current?.data.next_1_hours) throw new Error('met_no_missing_current_forecast');
  return {
    provider: 'met-no',
    temperature: current.data.instant.details.air_temperature,
    rain: current.data.next_1_hours.details.precipitation_amount,
    freshUntil: metNorwayFreshUntil(response.headers),
    lastModified: response.headers.get('last-modified'),
  };
}

const inFlight = new WeakMap<WeatherCacheStore, Map<string, Promise<Weather>>>();

export function currentWeather(
  cache: WeatherCacheStore,
  region: z.infer<typeof regionSchema>,
  requestId: string,
): Promise<Weather> {
  let requests = inFlight.get(cache);
  if (!requests) {
    requests = new Map();
    inFlight.set(cache, requests);
  }
  const existing = requests.get(region);
  if (existing) return existing;
  let request: Promise<Weather>;
  request = loadCurrentWeather(cache, region, requestId).finally(() => {
    if (requests!.get(region) === request) requests!.delete(region);
  });
  requests.set(region, request);
  return request;
}

async function loadCurrentWeather(
  cache: WeatherCacheStore,
  region: z.infer<typeof regionSchema>,
  requestId: string,
): Promise<Weather> {
  const [openMeteoCache, metNorwayCache] = await Promise.all([
    cache.get(region, 'open-meteo'),
    cache.get(region, 'met-no'),
  ]);
  if (openMeteoCache && openMeteoCache.freshUntil.getTime() > Date.now()) {
    return { provider: openMeteoCache.provider, temperature: openMeteoCache.temperature, rain: openMeteoCache.rain };
  }

  if (!await cache.isCoolingDown('open-meteo')) {
    let weather: WeatherCacheEntry | undefined;
    try {
      weather = await fetchOpenMeteo(region);
    } catch (error) {
      if (error instanceof WeatherProviderError && error.status === 429) {
        const blockedUntil = retryAfterDate(error.retryAfter, openMeteoCooldownMs);
        await cache.setCooldown('open-meteo', blockedUntil);
        console.warn(`[weather] provider_rate_limited provider=open-meteo region=${region} blocked_until=${blockedUntil.toISOString()} request_id=${requestId}`);
      } else {
        console.warn(`[weather] provider_unavailable provider=open-meteo region=${region} reason=${weatherFailureReason(error)} request_id=${requestId}`);
      }
    }
    if (weather) {
      await cache.save(region, weather);
      await cache.clearCooldown('open-meteo');
      return { provider: weather.provider, temperature: weather.temperature, rain: weather.rain };
    }
  }

  if (metNorwayCache && metNorwayCache.freshUntil.getTime() > Date.now()) {
    return { provider: metNorwayCache.provider, temperature: metNorwayCache.temperature, rain: metNorwayCache.rain };
  }
  if (await cache.isCoolingDown('met-no')) {
    throw new HttpError(503, 'WEATHER_UNAVAILABLE', 'Chưa tải được thời tiết khu vực.');
  }
  let weather: WeatherCacheEntry;
  try {
    weather = await fetchMetNorway(region, metNorwayCache);
  } catch (error) {
    const retryAfter = retryAfterDate(
      error instanceof WeatherProviderError ? error.retryAfter : null,
      metNorwayMinimumCacheMs,
    );
    const blockedUntil = new Date(Math.max(
      retryAfter.getTime(),
      Date.now() + metNorwayMinimumCacheMs,
    ));
    await cache.setCooldown('met-no', blockedUntil);
    console.warn(`[weather] provider_unavailable provider=met-no region=${region} reason=${weatherFailureReason(error)} request_id=${requestId}`);
    throw new HttpError(503, 'WEATHER_UNAVAILABLE', 'Chưa tải được thời tiết khu vực.');
  }
  await cache.save(region, weather);
  await cache.clearCooldown('met-no');
  console.info(`[weather] provider_selected provider=met-no region=${region} request_id=${requestId}`);
  return { provider: weather.provider, temperature: weather.temperature, rain: weather.rain };
}

export async function suggestCare(crop: CropProfile, weather: Weather) {
  const model = configuredChatModel();
  if (model) {
    try {
      const result = await model([], { crop, temperatureC: weather.temperature, precipitationMm: weather.rain },
        'Gợi ý một việc chăm cây hôm nay dựa trên loài cây, ngày trồng nếu có và thời tiết khu vực. Viết tối đa hai câu.');
      if (result.inScope && !result.unclear) return { ...weather, advice: result.text, source: 'model' };
    } catch { /* Dùng hướng dẫn theo loài và thời tiết khi nhà cung cấp gián đoạn. */ }
  }
  let advice = 'Quan sát hai mặt lá và kiểm tra đất quanh gốc trước khi tưới.';
  if (weather.rain > 0) advice = 'Nếu chậu ngoài trời vừa gặp mưa, kiểm tra thoát nước trước khi tưới.';
  else if (weather.temperature >= 32) advice = 'Trời nóng, kiểm tra đất vào sáng sớm và quan sát lá vào chiều mát.';
  else if (['mint', 'basil'].includes(crop.code)) advice = 'Chậu rau thơm nhỏ dễ khô. Chạm vào mặt đất để kiểm tra độ ẩm trước khi tưới.';
  return { ...weather, advice, source: 'guide' };
}
