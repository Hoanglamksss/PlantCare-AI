import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const ts = require('typescript');
const compile = (source) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaderSource = compile(await readFile(new URL('../frontend/src/protected-photo.ts', import.meta.url), 'utf8'));
const { protectedPhotoPath, loadProtectedPhoto } = await import(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`);
const apiSource = compile(await readFile(new URL('../frontend/src/api.ts', import.meta.url), 'utf8'))
  .replace(/^import .*\r?\n/gm, '').replace(/\bexport /g, '');
const photoUrl = '/api/v1/community/posts/fixture-post/photos/fixture-photo';

function fixtureApi(responses = [new Response(new Blob(['fixture'], { type: 'image/jpeg' }))]) {
  const calls = [];
  let refreshes = 0;
  const context = {
    fetch: async (...args) => { calls.push(args); return responses.shift(); },
    freshAccessToken: async () => 'fixture-token',
    refreshAccessToken: async () => { refreshes++; return 'fixture-refreshed'; },
    clearLocalSession: async () => {},
    SupabaseSetupError: class extends Error {},
    SupabaseSessionError: class extends Error {},
  };
  vm.runInNewContext(`${apiSource}\nglobalThis.fixture = { requestBlob, ApiError, displayError };`, context);
  return { ...context.fixture, calls, get refreshes() { return refreshes; } };
}

test('protected image loader uses the real Bearer request flow and gives img only an object URL', async () => {
  const api = fixtureApi();
  const loaded = [], revoked = [];
  const task = loadProtectedPhoto(photoUrl, {
    read: api.requestBlob,
    createUrl: (blob) => { assert.equal(blob.type, 'image/jpeg'); return 'blob:fixture-photo'; },
    revokeUrl: (src) => revoked.push(src),
  }, (src) => loaded.push(src), assert.fail);
  await task.finished;
  assert.equal(api.calls[0][0], photoUrl, 'the API prefix is applied exactly once');
  assert.deepEqual(Object.fromEntries(Object.entries(api.calls[0][1].headers)), { Authorization: 'Bearer fixture-token' });
  assert.equal(api.calls[0][1].credentials, 'omit');
  assert.equal(api.calls[0][1].cache, 'no-store');
  assert.deepEqual(loaded, ['blob:fixture-photo']);
  task.dispose(); task.dispose();
  assert.equal(api.calls[0][1].signal.aborted, true);
  assert.deepEqual(revoked, ['blob:fixture-photo']);
});

test('an expired image token is refreshed through the existing API helper', async () => {
  const api = fixtureApi([new Response('{}', { status: 401 }), new Response(new Blob(['fixture'], { type: 'image/jpeg' }))]);
  const task = loadProtectedPhoto(photoUrl, { read: api.requestBlob, createUrl: () => 'blob:refreshed', revokeUrl() {} }, () => {}, assert.fail);
  await task.finished;
  assert.equal(api.refreshes, 1);
  assert.equal(api.calls.length, 2);
  assert.equal(api.calls[1][1].headers.Authorization, 'Bearer fixture-refreshed');
  task.dispose();
});

test('disposing a pending image blocks stale updates and does not allocate an object URL', async () => {
  let resolve;
  const loaded = [], errors = [], created = [];
  let signal;
  const task = loadProtectedPhoto(photoUrl, {
    read: (_path, requestSignal) => { signal = requestSignal; return new Promise((done) => { resolve = done; }); },
    createUrl: () => { created.push(true); return 'blob:stale'; }, revokeUrl() {},
  }, (src) => loaded.push(src), (error) => errors.push(error));
  task.dispose();
  resolve(new Blob(['fixture'], { type: 'image/jpeg' }));
  await task.finished;
  assert.equal(signal.aborted, true);
  assert.deepEqual([loaded, errors, created], [[], [], []]);
});

test('permission errors are surfaced without handing a protected route to img', async () => {
  const api = fixtureApi([Response.json({ code: 'AUTH_REQUIRED', message: 'Fixture expired session' }, { status: 401 }), Response.json({ code: 'AUTH_REQUIRED', message: 'Fixture expired session' }, { status: 401 })]);
  const loaded = [], errors = [];
  let expirations = 0;
  const task = loadProtectedPhoto(photoUrl, { read: api.requestBlob, createUrl: () => assert.fail('must not create an object URL'), revokeUrl() {} }, (src) => loaded.push(src), (error) => {
    errors.push(error);
    api.displayError(error, () => expirations++);
  });
  await task.finished;
  assert.deepEqual(loaded, []);
  assert.equal(errors[0].status, 401);
  assert.equal(errors[0].code, 'AUTH_REQUIRED');
  assert.equal(expirations, 1);
  task.dispose();
});

test('external, protocol-relative and traversal paths cannot receive an authorized image request', async () => {
  for (const url of ['https://example.test/api/v1/community/photos/fixture', '//example.test/api/v1/community/photos/fixture', '//plantcare.invalid/api/v1/community/photos/fixture', '/api/v1/../../private', 'data:image/jpeg;base64,fixture']) {
    let reads = 0;
    const errors = [];
    const task = loadProtectedPhoto(url, { read: async () => { reads++; }, createUrl: () => '', revokeUrl() {} }, assert.fail, (error) => errors.push(error));
    await task.finished;
    assert.equal(reads, 0);
    assert.equal(errors.length, 1);
    task.dispose();
  }
  assert.equal(protectedPhotoPath('/api/v1/profile/avatar?v=fixture'), '/profile/avatar?v=fixture');
});

test('non-image responses cannot be used as image object URLs', async () => {
  const errors = [];
  const task = loadProtectedPhoto(photoUrl, { read: async () => new Blob(['fixture'], { type: 'application/json' }), createUrl: () => assert.fail('must not allocate'), revokeUrl() {} }, assert.fail, (error) => errors.push(error));
  await task.finished;
  assert.equal(errors.length, 1);
  task.dispose();
});
