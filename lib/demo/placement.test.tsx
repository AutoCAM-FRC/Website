import { expect, test } from 'vitest';
import { tourPlacement, type TourStatus } from '@/app/pc/[id]/[teamid]/workspace/tour';

const parts = [
  { id: 1, ticket: '' },
  { id: 2, ticket: 'TUTORIAL-EXTRA' },
  { id: 3, ticket: 'TUTORIAL-EXTRA' },
  { id: 4, ticket: 'TUTORIAL' },
];
const tour: TourStatus = { required: true, interactive: true, step: 4, placed: false, practice: { team_id: 9, category_id: 1, part_id: 1, plate_id: 10 } };

test('waits until the visitor adds their uploaded part before saving anything', () => {
  expect(tourPlacement({ tour, categoryId: 1, parts, onPlate: {}, saved: {} })).toBeNull();
});

test('saves the uploaded part plus one of each sample part', () => {
  expect(tourPlacement({ tour, categoryId: 1, parts, onPlate: { 4: 1 }, saved: {} })).toEqual({ 4: 1, 2: 1, 3: 1 });
});

test('does nothing once the server already holds that placement', () => {
  expect(tourPlacement({ tour, categoryId: 1, parts, onPlate: { 4: 1, 2: 1, 3: 1 }, saved: { 4: 1, 2: 1, 3: 1 } })).toBeNull();
});

test('ignores other steps, other materials and finished placements', () => {
  expect(tourPlacement({ tour: { ...tour, step: 5 }, categoryId: 1, parts, onPlate: { 4: 1 }, saved: {} })).toBeNull();
  expect(tourPlacement({ tour, categoryId: 2, parts, onPlate: { 4: 1 }, saved: {} })).toBeNull();
  expect(tourPlacement({ tour: { ...tour, placed: true }, categoryId: 1, parts, onPlate: { 4: 1 }, saved: {} })).toBeNull();
  expect(tourPlacement({ tour: { ...tour, interactive: false }, categoryId: 1, parts, onPlate: { 4: 1 }, saved: {} })).toBeNull();
});
