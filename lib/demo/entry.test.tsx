// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Demo from '@/app/demo/page';
vi.mock('@/components/DemoAccess/Turnstile', () => ({default: ({onToken}: {onToken: (token: string) => void}) => <button onClick={() => { onToken('verified-test-token'); onToken('verified-test-token'); }}>Verification fixture</button>}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
test('entry only shows verification and automatically submits one verified token', async () => {
 const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({siteKey: 'test-site'})).mockImplementation(() => new Promise(() => {}));
 render(<Demo/>);
 const verification = await screen.findByRole('button', {name: 'Verification fixture'});
 expect(screen.queryByRole('heading')).toBeNull();
 expect(screen.queryByText('Open demo →')).toBeNull();
 fireEvent.click(verification);
 await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
 expect(fetcher.mock.calls[1]).toEqual(['/api/demo/session', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: 'verified-test-token'})}]);
 expect(screen.queryByRole('button')).toBeNull();
});
test('a rejected token or quota error waits for an explicit retry', async () => {
 const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({siteKey: 'test-site'})).mockResolvedValueOnce(Response.json({message: 'Daily allowance reached.'}, {status: 429}));
 render(<Demo/>);
 fireEvent.click(await screen.findByRole('button', {name: 'Verification fixture'}));
 expect((await screen.findByRole('alert')).textContent).toBe('Daily allowance reached.');
 expect(fetcher).toHaveBeenCalledTimes(2);
 expect(screen.queryByRole('button', {name: 'Verification fixture'})).toBeNull();
 fireEvent.click(screen.getByRole('button', {name: 'Try again'}));
 await screen.findByRole('button', {name: 'Verification fixture'});
 expect(fetcher).toHaveBeenCalledTimes(2);
});
