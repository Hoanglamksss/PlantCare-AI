import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError } from '../src/errors.js';
import { currentWeather } from '../src/modules/schedules/suggestions.js';

test('retries transient weather provider failures once', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) throw new TypeError('fetch failed');
    return new Response(JSON.stringify({
      current: { temperature_2m: 27, precipitation: 0.2 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  assert.deepEqual(await currentWeather('hcm', 'test-weather-request'), { temperature: 27, rain: 0.2 });
  assert.equal(calls, 2);
});

test('does not retry non-transient weather provider status codes', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('', { status: 429 });
  });
  t.mock.method(console, 'warn', () => undefined);

  await assert.rejects(
    currentWeather('danang', 'test-weather-request'),
    error => error instanceof HttpError && error.code === 'WEATHER_UNAVAILABLE',
  );
  assert.equal(calls, 1);
});
