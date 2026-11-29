import library from '@/public/demo-assets/aluminum-iq-tools.json';
import plateManifest from '@/public/demo-assets/battery-plate-manifest.json';
import tubeManifest from '@/public/demo-assets/front-chassis-tube-manifest.json';

export const demoTools = library.data.map(tool => ({
  name: tool.description, type: tool.type, diameter: tool.geometry.DC,
  fluteLength: tool.geometry.LCF, unit: tool.unit,
}));
export const samples = {
  plate: { name: 'Battery plate', detail: 'A flat plate with holes and a contoured edge.', size: '9.625 × 5.625 × 0.125 in', slug: 'battery-plate', programs: plateManifest.programs, setups: 1 },
  tube: { name: 'Front chassis tube', detail: 'A rectangular tube with features on four faces.', size: '20.5 × 2 × 2 in · 0.125 in wall', slug: 'front-chassis-tube', programs: tubeManifest.programs, setups: 4 },
};
export type Sample = keyof typeof samples;
export type DemoInputs = { thickness: string; width: string; length: string; material: string; tools: boolean };
export const defaultInputs: DemoInputs = { thickness: '0.125', width: '24', length: '48', material: 'AL 6061', tools: true };
export function validateDemo(sample: Sample, input: DemoInputs): string[] {
  const issues: string[] = [];
  const t = Number(input.thickness), w = Number(input.width), l = Number(input.length);
  if (!input.thickness.trim() || !Number.isFinite(t) || t <= 0) issues.push('Enter a positive stock thickness in inches.');
  else if (t < 0.123 - 1e-6) issues.push('Stock is thinner than the modeled 0.125 in part. Restore 0.125 in stock.');
  else if (t > 0.127 + 1e-6) issues.push('Thicker stock needs a facing operation. This workflow does not face stock; use 0.125 in.');
  if (input.material !== 'AL 6061') issues.push('These recorded toolpaths use AL 6061. Restore AL 6061 or use your own workspace for another material.');
  if (!input.tools) issues.push('Required cutting tools are missing. Select the AluminumIQ library before continuing.');
  if (sample === 'plate') {
    if (!input.width.trim() || !input.length.trim() || !Number.isFinite(w) || !Number.isFinite(l) || w <= 0 || l <= 0) issues.push('Enter positive sheet dimensions in inches.');
    else if (!((w >= 6.375 && l >= 10.375) || (l >= 6.375 && w >= 10.375))) issues.push('The plate will not fit with the example clearance. Use a sheet at least 6.375 × 10.375 in, or restore the preset.');
    else if (w !== 24 || l !== 48) issues.push('The saved Fusion run uses a 24 × 48 in sheet. Restore that preset to inspect its result; use your workspace to calculate another arrangement.');
  }
  if (!issues.length && t !== 0.125) issues.push('This thickness is within the example tolerance, but the saved run used exactly 0.125 in. Restore the preset to inspect its matching result.');
  return issues;
}
