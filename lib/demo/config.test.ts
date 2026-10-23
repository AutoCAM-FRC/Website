import { describe, expect, test } from 'vitest';
import { defaultInputs, demoTools, samples, validateDemo } from './config';
describe('Guided demo mistakes and result provenance', () => {
  test('both saved presets pass', () => { expect(validateDemo('plate', defaultInputs)).toEqual([]); expect(validateDemo('tube', defaultInputs)).toEqual([]); });
  test('thin stock and thick stock explain the correction', () => { expect(validateDemo('plate', { ...defaultInputs, thickness: '0.1' }).join()).toContain('thinner'); expect(validateDemo('plate', { ...defaultInputs, thickness: '0.2' }).join()).toContain('facing'); });
  test('empty and nonfinite thickness never passes', () => { for (const thickness of ['', 'NaN', 'Infinity', '-1', '0']) expect(validateDemo('plate', { ...defaultInputs, thickness }).length).toBeGreaterThan(0); });
  test('small sheet and missing tools block progression', () => { expect(validateDemo('plate', { ...defaultInputs, width: '4', length: '4' }).join()).toContain('not fit'); expect(validateDemo('tube', { ...defaultInputs, tools: false }).join()).toContain('missing'); });
  test('other valid settings cannot masquerade as the saved run', () => { expect(validateDemo('plate', { ...defaultInputs, width: '30' }).join()).toContain('saved Fusion run'); expect(validateDemo('plate', { ...defaultInputs, thickness: '0.124' }).join()).toContain('saved run'); expect(validateDemo('tube', { ...defaultInputs, material: 'Polycarb' }).join()).toContain('AL 6061'); });
  test('real manifests retain 2 and 12 programs and nine tools', () => { expect(samples.plate.programs).toHaveLength(2); expect(samples.tube.programs).toHaveLength(12); expect(demoTools).toHaveLength(9); });
});
