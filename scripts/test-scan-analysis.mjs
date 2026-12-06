import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const ts = require('typescript');
const source = await readFile(new URL('../frontend/src/scan-analysis.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { analyzeSavedScan, mergeScan, scanAiLabel } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);

const scan = {
  id: '11111111-1111-4111-8111-111111111111', status: 'completed', speciesCode: 'basil',
  plantId: '22222222-2222-4222-8222-222222222222', createdAt: '2026-12-01T00:00:00Z',
  aiAnalysis: null,
};
const plant = { id: scan.plantId, speciesCode: 'basil', nickname: 'Fixture basil' };
const analysis = {
  suspectedDisease: 'Fixture observation', confidence: 'thấp', symptomsObserved: ['Fixture leaf symptom'],
  treatmentSteps: ['Fixture care step'], consultAgronomistWhen: 'Fixture follow-up',
};
const image = { mimeType: 'image/jpeg', data: 'fixture-image-bytes' };

function fixture(overrides = {}) {
  const calls = [];
  const services = {
    async loadPlant(id) { calls.push(['plant', id]); return plant; },
    async syncPlant(value) { calls.push(['sync', value.id]); },
    async loadPhoto(id) { calls.push(['photo', id]); return new Blob(['stored-photo'], { type: 'image/jpeg' }); },
    async preparePhoto(photo) { calls.push(['prepare', await photo.text()]); return image; },
    async analyze(input) { calls.push(['analyze', input]); return analysis; },
    async save(id, value) { calls.push(['save', id, value]); return { ...scan, aiAnalysis: value }; },
    ...overrides,
  };
  return { calls, services };
}

test('legacy completed record remains missing AI and can retry the same private saved photo', async () => {
  const { calls, services } = fixture();
  assert.equal(scanAiLabel(scan), 'Chưa có phân tích AI');
  assert.equal(scanAiLabel(scan, true), 'Đang phân tích AI…');
  const result = await analyzeSavedScan(scan, services);
  assert.deepEqual(calls, [
    ['plant', scan.plantId], ['sync', scan.plantId], ['photo', scan.id], ['prepare', 'stored-photo'],
    ['analyze', { image, speciesCode: 'basil', plantId: scan.plantId }], ['save', scan.id, analysis],
  ]);
  assert.equal(result.id, scan.id);
  assert.deepEqual(result.aiAnalysis, analysis);
  assert.equal(scanAiLabel(result), 'Đã có phân tích AI');
});

test('new scan sends its original image and stored scan context without re-uploading or fetching it again', async () => {
  const { calls, services } = fixture();
  await analyzeSavedScan(scan, services, {
    original: new File(['original-photo'], 'fixture.jpg', { type: 'image/jpeg' }), plants: [plant],
  });
  assert.equal(calls.some(([name]) => name === 'plant' || name === 'photo'), false);
  assert.deepEqual(calls.find(([name]) => name === 'prepare'), ['prepare', 'original-photo']);
  assert.deepEqual(calls.find(([name]) => name === 'analyze')[1], { image, speciesCode: 'basil', plantId: scan.plantId });
  assert.equal(calls.find(([name]) => name === 'save')[1], scan.id);
});

test('AI provider failure never writes an analysis or treats legacy completed as AI success', async () => {
  const { calls, services } = fixture({ async analyze() { throw new Error('Fixture provider unavailable'); } });
  await assert.rejects(analyzeSavedScan(scan, services), /Fixture provider unavailable/);
  assert.equal(calls.some(([name]) => name === 'save'), false);
  assert.equal(scanAiLabel(scan, false, true), 'Phân tích AI chưa thành công');
});

test('analysis save must return the same diagnosis with an AI result', async () => {
  const { services } = fixture({ async save() { return scan; } });
  await assert.rejects(analyzeSavedScan(scan, services), /Chưa lưu được kết quả AI/);
});

test('stale poll and history snapshots cannot erase a saved AI analysis', () => {
  const complete = { ...scan, aiAnalysis: analysis, aiStatus: 'completed' };
  const stale = { ...scan, aiAnalysis: null, aiStatus: 'missing', status: 'processing' };
  const merged = mergeScan(complete, stale);
  assert.deepEqual(merged.aiAnalysis, analysis);
  assert.equal(merged.aiStatus, 'completed');
  assert.equal(scanAiLabel(merged), 'Đã có phân tích AI');
  assert.equal(mergeScan(complete, { ...stale, id: 'another-fixture' }).aiAnalysis, null);
});

test('aborting a non-cancellable image preparation stops the visible attempt and prevents AI/save', async () => {
  const controller = new AbortController();
  let finishPreparation;
  const { calls, services } = fixture({
    preparePhoto() { return new Promise((resolve) => { finishPreparation = resolve; }); },
  });
  const attempt = analyzeSavedScan({ ...scan, plantId: null }, services, {
    original: new File(['fixture'], 'fixture.jpg', { type: 'image/jpeg' }), signal: controller.signal,
  });
  const rejected = assert.rejects(attempt, { name: 'AbortError' });
  controller.abort();
  await rejected;
  finishPreparation(image);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.some(([name]) => name === 'analyze' || name === 'save'), false);
});

test('an already aborted attempt does not read a plant, photo or model', async () => {
  const { calls, services } = fixture();
  await assert.rejects(analyzeSavedScan(scan, services, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});
