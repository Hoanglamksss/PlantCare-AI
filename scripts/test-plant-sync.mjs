import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const ts = require('typescript');
const source = await readFile(new URL('../frontend/src/chat-data.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { syncPlant, syncPlantForSchedule } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

const accountId = '11111111-1111-4111-8111-111111111111';
const authUserId = '22222222-2222-4222-8222-222222222222';
const plant = {
  id: '33333333-3333-4333-8333-333333333333',
  nickname: 'Fixture tomato', speciesName: 'Cà chua',
  location: 'Ban công thử nghiệm', plantedOn: '2026-12-01', note: 'Dữ liệu giả',
};

function fixture(authResult = { data: { user: { id: authUserId } }, error: null }) {
  const writes = [];
  const client = {
    auth: { async getUser() { return authResult; } },
    from(table) {
      return { async upsert(row, options) {
        writes.push({ table, row, options });
        return { error: null };
      } };
    },
  };
  return { client, writes };
}

for (const sync of [syncPlant, syncPlantForSchedule]) {
  test(`${sync.name} uses the authenticated Supabase identity and repeats the same upsert key`, async () => {
    const { client, writes } = fixture();
    await sync(client, plant);
    await sync(client, plant);
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], writes[1]);
    assert.equal(writes[0].table, 'plants');
    assert.equal(writes[0].row.user_id, authUserId);
    assert.notEqual(writes[0].row.user_id, accountId);
    assert.equal(writes[0].row.external_id, plant.id);
    assert.deepEqual(writes[0].options, { onConflict: 'user_id,external_id' });
  });
}

for (const [name, authResult] of [
  ['missing user', { data: { user: null }, error: null }],
  ['auth error', { data: { user: null }, error: { message: 'Fixture expired session' } }],
]) {
  test(`plant sync rejects ${name} before any database write`, async () => {
    const { client, writes } = fixture(authResult);
    await assert.rejects(syncPlant(client, plant), /Phiên đăng nhập Supabase đã hết hạn/);
    assert.equal(writes.length, 0);
  });
}
