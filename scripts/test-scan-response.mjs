import assert from 'node:assert/strict';
import test from 'node:test';
import { responseData } from '../backend/dist/modules/diagnosis/router.js';

const row = {
  id: '11111111-1111-4111-8111-111111111111', status: 'completed',
  speciesCode: 'basil', plantId: null, createdAt: new Date('2026-12-01T00:00:00Z'),
  outcome: 'uncertain', modelVersion: 'visual-screening-fixture', failureCode: null,
  readyPhoto: true, screening: { findings: [{ code: 'dark_spots', label: 'Fixture', detail: 'Synthetic observation' }] },
  aiAnalysis: null,
};

test('completed visual screening is explicitly missing AI and cannot create canned care advice', () => {
  const result = responseData(row);
  assert.equal(result.aiStatus, 'missing');
  assert.equal(result.aiAnalysis, null);
  for (const field of ['recommendation', 'possibleCauses', 'careSteps']) assert.equal(field in result, false);
});

test('only stored AI provides a completed AI result independently of the screening job', () => {
  const aiAnalysis = {
    suspectedDisease: 'Fixture observation', confidence: 'thấp', symptomsObserved: ['Fixture symptom'],
    treatmentSteps: ['Fixture care'], consultAgronomistWhen: 'Fixture escalation',
  };
  const result = responseData({ ...row, status: 'processing', aiAnalysis });
  assert.equal(result.status, 'processing');
  assert.equal(result.aiStatus, 'completed');
  assert.deepEqual(result.aiAnalysis, aiAnalysis);
});

test('screening retry eligibility remains limited to recoverable storage/provider failures', () => {
  assert.equal(responseData({ ...row, status: 'failed', failureCode: 'SCREENING_UNAVAILABLE' }).retryable, true);
  assert.equal(responseData({ ...row, status: 'failed', failureCode: 'PHOTO_UNAVAILABLE' }).retryable, false);
});
