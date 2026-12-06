import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { nextOccurrence, latestOccurrence } from '../backend/dist/modules/schedules/recurrence.js';
import { processDueSchedules } from '../backend/dist/modules/schedules/worker.js';
import { currentWeather, suggestCare } from '../backend/dist/modules/schedules/suggestions.js';
import { configuredEmail } from '../backend/dist/modules/auth/email-provider.js';

const rule = { startDate: '2028-01-31', time: '07:00', recurrence: 'monthly', interval: 1 };
const at = text => new Date(text);
const timestamp = date => date?.toISOString();

describe('Các lần lặp theo giờ Việt Nam', () => {
  it('giữ ngày gốc khi đi qua tháng 2 của năm nhuận', () => {
    const february = nextOccurrence(rule, at('2028-02-01T00:00:00Z'));
    assert.equal(timestamp(february), '2028-02-29T00:00:00.000Z');
    assert.equal(timestamp(nextOccurrence(rule, new Date(+february + 1))), '2028-03-31T00:00:00.000Z');
  });
  it('bắt đầu ở đúng ngày, xử lý mỗi N ngày và mỗi tuần', () => {
    const input = { ...rule, recurrence: 'daily', interval: 3 };
    assert.equal(latestOccurrence(input, at('2028-01-30T23:59:59Z')), null);
    assert.equal(timestamp(nextOccurrence(input, at('2028-02-01T00:00:00Z'))), '2028-02-03T00:00:00.000Z');
    assert.equal(timestamp(nextOccurrence({ ...rule, recurrence: 'weekly', interval: 2 }, at('2028-02-01T00:00:00Z'))), '2028-02-14T00:00:00.000Z');
    assert.equal(nextOccurrence({ ...rule, recurrence: 'once' }, at('2028-02-01T00:00:00Z')), null);
  });
  it('worker nhắc trước 5 phút và lên lịch lần tiếp theo', async () => {
    const now = at('2028-02-28T23:55:00Z');
    const due = { ...rule, id: randomUUID(), owner: randomUUID(), plantId: randomUUID(), remindBefore: 5,
      nickname: 'Cây thử', title: 'Tưới cây', activity: 'watering' };
    const writes = [];
    const client = {
      release() {},
      async query(sql, args) {
        if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ locked: true }] };
        if (sql.includes('SELECT clock_timestamp() AS now')) return { rows: [{ now }] };
        if (sql.includes('FOR UPDATE OF schedule SKIP LOCKED')) return { rows: [due] };
        if (sql.includes('INSERT INTO notifications') || sql.includes('UPDATE care_schedules')) writes.push(args);
        return { rows: [], rowCount: 1 };
      },
    };
    assert.equal(await processDueSchedules({ connect: async () => client }), 1);
    assert.equal(timestamp(writes[0][3]), '2028-02-29T00:00:00.000Z');
    assert.equal(timestamp(writes[1][1]), '2028-03-31T00:00:00.000Z');
  });
});

describe('Nhà cung cấp giả lập', () => {
  it('tái sử dụng thời tiết và giữ nguồn hướng dẫn khi dùng quy tắc', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ current: { temperature_2m: 30, precipitation: 4 } }));
    const entries = new Map();
    const cooldowns = new Map();
    const cache = {
      async get(region, provider) { return entries.get(`${region}:${provider}`); },
      async save(region, entry) { entries.set(`${region}:${entry.provider}`, entry); },
      async isCoolingDown(provider) { return (cooldowns.get(provider)?.getTime() ?? 0) > Date.now(); },
      async setCooldown(provider, blockedUntil) { cooldowns.set(provider, blockedUntil); },
      async clearCooldown(provider) { cooldowns.delete(provider); },
    };
    const weather = await currentWeather(cache, 'hanoi', 'fixture-weather');
    assert.deepEqual(await currentWeather(cache, 'hanoi', 'fixture-weather-cached'), weather);
    assert.deepEqual(weather, { temperature: 30, rain: 4, provider: 'open-meteo' });
    assert.equal(fetch.mock.callCount(), 1);
    const previous = process.env.CHAT_MODEL_URL;
    delete process.env.CHAT_MODEL_URL;
    try {
      const result = await suggestCare({ code: 'basil', species: 'Húng quế', plantedOn: null }, weather);
      assert.equal(result.source, 'guide');
      assert.match(result.advice, /mưa/);
    } finally {
      if (previous !== undefined) process.env.CHAT_MODEL_URL = previous;
    }
  });
  it('gửi đúng nội dung tiếng Việt và thoát HTML do người dùng nhập', async (t) => {
    let body;
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      body = JSON.parse(init.body);
      return new Response(null, { status: 202 });
    });
    const send = configuredEmail({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'fixture', EMAIL_FROM: 'garden@example.test' });
    await send({ id: randomUUID(), to: 'recipient@example.test', subject: 'Nhắc lịch', text: 'Cần tưới cây thử. <Cây thử>' });
    assert.match(body.html, /PlantCare/);
    assert.match(body.html, /&lt;Cây thử&gt;/);
    assert.match(body.html, /Cần tưới cây thử/);
    assert.deepEqual(body.to, ['recipient@example.test']);
  });
});
