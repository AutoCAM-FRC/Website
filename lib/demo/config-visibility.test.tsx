// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FusionInputs from '@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/FusionInputs/FusionInputs';
vi.mock('next/navigation', () => ({useSearchParams: () => new URLSearchParams()}));
vi.mock('@/lib/trpc/client', () => ({default: {teams: {get: {query: async () => [{id: 1, box_tube_material_id: 2}]}}}}));
vi.mock('@/components/FileUploadModal/FileUploadModal', () => ({default: () => null}));
vi.mock('@/components/ToolLibraryEditor/ToolLibraryEditorModal', () => ({default: () => null}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
test('guest config tabs show the actual linked preset while fields remain read-only', async () => {
 const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
  const url = String(input);
  return Response.json(url.endsWith('/machines') ? [{id: 3, name: 'Laguna IQ', file: 'post.cps', can_run_plates: true}] : url.endsWith('/materials') ? [{id: 2, name: 'AL 6061'}] : [{id: 4, name: 'AluminumIQ', material_ids: [2], machine_ids: [3]}]);
 });
 const {container} = render(<FusionInputs teamId={1} readOnly/>);
 expect((await screen.findByDisplayValue('Laguna IQ')).matches(':disabled')).toBe(true);
 fireEvent.click(screen.getByText('Materials', {exact: true}));
 expect((await screen.findAllByDisplayValue('AL 6061')).every(field => field.matches(':disabled'))).toBe(true);
 fireEvent.click(screen.getByText('Tools', {exact: true}));
 expect((await screen.findByDisplayValue('AluminumIQ')).matches(':disabled')).toBe(true);
 expect(container.querySelector('[data-tour="fusion-inputs"]')).not.toBeNull();
 expect(fetcher.mock.calls.every(([,options]) => !options?.method || options.method === 'GET')).toBe(true);
});
