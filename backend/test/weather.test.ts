import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError } from '../src/errors.js';
import {
  currentWeather,
  type WeatherCacheEntry,
  type WeatherCacheStore,
  type WeatherProvider,
} from '../src/modules/schedules/suggestions.js';

class MemoryWeatherCache implements WeatherCacheStore {
  readonly entries = new Map<string, WeatherCacheEntry>();
  readonly cooldowns = new Map<WeatherProvider, Date>();

  async get(region: string, provider: WeatherProvider) {
    return this.entries.get(`${region}:${provider}`);
  }

  async save(region: string, entry: WeatherCacheEntry) {
    this.entries.set(`${region}:${entry.provider}`, entry);
  }

  async isCoolingDown(provider: WeatherProvider) {
    return (this.cooldowns.get(provider)?.getTime() ?? 0) > Date.now();
  }

  async setCooldown(provider: WeatherProvider, blockedUntil: Date) {
    this.cooldowns.set(provider, blockedUntil);
  }

  async clearCooldown(provider: WeatherProvider) {
    this.cooldowns.delete(provider);
  }
}

const metForecast = {
  properties: {
    timeseries: [{
      time: new Date().toISOString(),
      data: {
        instant: { details: { air_temperature: 23.5 } },
        next_1_hours: { details: { precipitation_amount: 0.4 } },
      },
    }],
  },
};

test('falls back to MET Norway after Open-Meteo 429 and persists the three-hour cache', async t => {
  const cache = new MemoryWeatherCache();
  const calls = { openMeteo: 0, metNorway: 0 };
  const before = Date.now();
  t.mock.method(console, 'warn', () => undefined);
  t.mock.method(console, 'info', () => undefined);
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(String(input));
    if (url.hostname === 'api.open-meteo.com') {
      calls.openMeteo++;
      return new Response('', { status: 429, headers: { 'retry-after': '3600' } });
    }
    calls.metNorway++;
    return new Response(JSON.stringify(metForecast), {
      status: 200,
      headers: { 'content-type': 'application/json', 'last-modified': 'Wed, 21 Oct 2015 07:28:00 GMT' },
    });
  });

  assert.deepEqual(await currentWeather(cache, 'hanoi', 'weather-fallback-test'), {
    provider: 'met-no', temperature: 23.5, rain: 0.4,
  });
  assert.equal(calls.openMeteo, 1);
  assert.equal(calls.metNorway, 1);
  assert.ok(cache.entries.get('hanoi:met-no')!.freshUntil.getTime() >= before + 3 * 60 * 60 * 1000);
  assert.ok(cache.cooldowns.get('open-meteo')!.getTime() >= before + 60 * 60 * 1000);

  await currentWeather(cache, 'hanoi', 'weather-cache-test');
  assert.equal(calls.openMeteo, 1);
  assert.equal(calls.metNorway, 1);
});

test('revalidates expired MET Norway cache conditionally and observes its minimum cache age', async t => {
  const cache = new MemoryWeatherCache();
  cache.entries.set('danang:met-no', {
    provider: 'met-no',
    temperature: 24,
    rain: 0,
    freshUntil: new Date(Date.now() - 1),
    lastModified: 'Wed, 21 Oct 2015 07:28:00 GMT',
  });
  await cache.setCooldown('open-meteo', new Date(Date.now() + 60_000));
  const before = Date.now();
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'api.met.no');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('if-modified-since'), 'Wed, 21 Oct 2015 07:28:00 GMT');
    assert.match(headers.get('user-agent') ?? '', /PlantCare-AI/);
    return new Response(null, { status: 304, headers: { expires: new Date(Date.now() + 60 * 60 * 1000).toUTCString() } });
  });

  assert.deepEqual(await currentWeather(cache, 'danang', 'weather-revalidation-test'), {
    provider: 'met-no', temperature: 24, rain: 0,
  });
  assert.ok(cache.entries.get('danang:met-no')!.freshUntil.getTime() >= before + 3 * 60 * 60 * 1000);
});

test('preserves fresh MET Norway data when the Open-Meteo cache is expired', async t => {
  const cache = new MemoryWeatherCache();
  cache.entries.set('hcm:met-no', {
    provider: 'met-no',
    temperature: 29,
    rain: 0.1,
    freshUntil: new Date(Date.now() + 60 * 60 * 1000),
    lastModified: null,
  });
  cache.entries.set('hcm:open-meteo', {
    provider: 'open-meteo',
    temperature: 30,
    rain: 0,
    freshUntil: new Date(Date.now() - 1),
    lastModified: null,
  });
  await cache.setCooldown('open-meteo', new Date(Date.now() + 60_000));
  t.mock.method(globalThis, 'fetch', async () => {
    assert.fail('Fresh MET Norway cache should avoid another provider request.');
  });

  assert.deepEqual(await currentWeather(cache, 'hcm', 'weather-provider-cache-test'), {
    provider: 'met-no', temperature: 29, rain: 0.1,
  });
});

test('retries transient Open-Meteo failures once', async t => {
  const cache = new MemoryWeatherCache();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) throw new TypeError('fetch failed');
    return new Response(JSON.stringify({
      current: { temperature_2m: 27, precipitation: 0.2 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  assert.deepEqual(await currentWeather(cache, 'hcm', 'weather-retry-test'), {
    provider: 'open-meteo', temperature: 27, rain: 0.2,
  });
  assert.equal(calls, 2);
});

test('returns the established unavailable error when both providers fail', async t => {
  const cache = new MemoryWeatherCache();
  t.mock.method(console, 'warn', () => undefined);
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));

  await assert.rejects(
    currentWeather(cache, 'danang', 'weather-unavailable-test'),
    error => error instanceof HttpError && error.code === 'WEATHER_UNAVAILABLE',
  );
  assert.equal(await cache.isCoolingDown('met-no'), true);
});
