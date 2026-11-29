import { describe, expect, test } from 'vitest';
import { hasDownloadableResult, tubeJobStatus } from './jobResult';
const success = { id: 1, status: 'completed', response: { review_required: true, program_count: 12 } };
describe('CAM result visibility', () => {
 test('failed completions never offer a download', () => {
  const job = { ...success, response: { ...success.response, error: 'Tube needs a custom setup.' } };
  expect(hasDownloadableResult(job)).toBe(false);
  expect(tubeJobStatus([job])).toMatchObject({ status: 'error', completedJobId: null, error: 'Tube needs a custom setup.' });
 });
 test('a new failure supersedes an older success', () => {
  expect(tubeJobStatus([success, { id: 2, status: 'completed', response: { error: 'Tool too short' } }])).toMatchObject({ status: 'error', completedJobId: null });
 });
 test('a new queued retry supersedes an older completion', () => {
  expect(tubeJobStatus([success, { id: 2, status: 'pending', queue_position: 3 }])).toMatchObject({ status: 'pending', queuePosition: 3, completedJobId: null });
 });
 test('only verified CAM metadata offers a download', () => {
  expect(tubeJobStatus([success])).toMatchObject({ status: 'completed', completedJobId: 1 });
  for (const response of [null, {}, { review_required: true, program_count: 0 }, { review_required: true, program_count: 1.5 }]) expect(hasDownloadableResult({ response })).toBe(false);
 });
 test('arrangement previews are available only on success', () => {
  expect(hasDownloadableResult({ kind: 'plate:arrange', response: { arrangement: { version: 1 } } })).toBe(true);
  expect(hasDownloadableResult({ kind: 'plate:arrange', response: { error: 'Too large' } })).toBe(false);
 });
});
