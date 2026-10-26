// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import Tutorial from '@/components/Tutorial/Tutorial';
vi.mock('next/navigation', () => ({usePathname: () => '/dashboard/upload', useRouter: () => ({push: vi.fn(), replace: vi.fn()})}));
const state = (uploaded: boolean) => ({required: true, step: 2, uploaded, practice: {team_id: 1, category_id: 2, part_id: 3, plate_id: 4, mode: 'demo'}});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
test('a saved upload remains visibly complete after the tutorial is mounted again', async () => {
 vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(state(true)));
 render(<Tutorial/>);
 expect(await screen.findByRole('heading', {name: 'Upload complete'})).toBeTruthy();
 expect(screen.getByRole('status').textContent).toContain('STEP file uploaded');
 expect(screen.getByText(/You don’t need to upload it again/)).toBeTruthy();
 expect((screen.getByRole('button', {name: 'Next →'}) as HTMLButtonElement).disabled).toBe(false);
});
test('only a confirmed server upload changes the step to complete and unlocks Next', async () => {
 let uploaded = false;
 vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(state(uploaded)));
 render(<Tutorial/>);
 await screen.findByRole('heading', {name: 'Upload a STEP file'});
 expect(screen.queryByRole('status')).toBeNull();
 expect((screen.getByRole('button', {name: 'Next →'}) as HTMLButtonElement).disabled).toBe(true);
 uploaded = true;
 act(() => {window.dispatchEvent(new Event('autocam:tutorial-update'));});
 await waitFor(() => expect(screen.getByRole('status').textContent).toContain('STEP file uploaded'));
 expect((screen.getByRole('button', {name: 'Next →'}) as HTMLButtonElement).disabled).toBe(false);
});
