// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import TeamSettings from '@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/page';
vi.mock('next/navigation', () => ({useParams: () => ({teamid: '1'}), useRouter: () => ({push: vi.fn()})}));
vi.mock('@/lib/auth/client', () => ({authClient: {getSession: async () => ({data: {guest: true, user: {id: 'guest-id', email: 'guest@demo.invalid', emailVerified: false}}})}}));
vi.mock('@/app/dashboard/@tabs/settings/teamUpdate', () => ({useTabEvents: () => ({teams: [{id: 1, name: 'Demo workspace'}], notifyUpdate: vi.fn()})}));
vi.mock('@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/FusionInputs/FusionInputs', () => ({default: ({readOnly}: {readOnly: boolean}) => <p>{readOnly ? 'Read-only preset configuration' : 'Editable configuration'}</p>}));
vi.mock('@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/Collaborators/Collaborators', () => ({default: () => null}));
vi.mock('@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/ApiKeys/ApiKeys', () => ({default: () => <p>API key controls</p>}));
vi.mock('@/app/dashboard/@tabs/settings/@settingstabs/teams/[teamid]/FusionServer/FusionServer', () => ({default: () => null}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
test('an unverified guest sees preset configs without receiving account administration controls', async () => {
 vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([{email: 'guest@demo.invalid', name: 'Demo visitor', admin: true, isOwner: true}]));
 render(<TeamSettings/>);
 expect(await screen.findByText('Read-only preset configuration')).toBeTruthy();
 expect(screen.queryByText('API key controls')).toBeNull();
 expect(screen.queryByRole('button', {name: 'Rename'})).toBeNull();
});
