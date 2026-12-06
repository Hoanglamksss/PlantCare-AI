import { z } from 'zod';
import { HttpError } from '../../errors.js';
import { configuredChatModel } from '../chat/model.js';

export const regionSchema = z.enum(['hanoi', 'danang', 'hcm']);
const cities = { hanoi: [21.03, 105.85], danang: [16.05, 108.20], hcm: [10.78, 106.70] };
type Weather = { temperature: number; rain: number };
type CropProfile = { species: string; code: string; plantedOn: string | null };
const forecasts = new Map<string, { weather: Weather; expires: number }>();
const weatherTimeoutMs = 8_000;

class WeatherProviderError extends Error {
  constructor(readonly status: number) {
    super('weather_provider_error');
  }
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

export async function currentWeather(region: z.infer<typeof regionSchema>, requestId: string): Promise<Weather> {
  const saved = forecasts.get(region);
  if (saved && saved.expires > Date.now()) return saved.weather;

  const [latitude, longitude] = cities[region];
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(latitude), longitude: String(longitude), current: 'temperature_2m,precipitation',
  }).toString();
  let failure: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(weatherTimeoutMs) });
      if (!response.ok) throw new WeatherProviderError(response.status);
      const { current } = z.object({ current: z.object({ temperature_2m: z.number(), precipitation: z.number() }) }).parse(await response.json());
      const weather = { temperature: current.temperature_2m, rain: current.precipitation };
      forecasts.set(region, { weather, expires: Date.now() + 900000 });
      return weather;
    } catch (error) {
      failure = error;
      if (attempt === 0 && isTransientWeatherError(error)) continue;
      break;
    }
  }
  console.warn(`[weather] provider_unavailable region=${region} reason=${weatherFailureReason(failure)} request_id=${requestId}`);
  throw new HttpError(503, 'WEATHER_UNAVAILABLE', 'Chưa tải được thời tiết khu vực.');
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
