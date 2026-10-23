import { beforeEach, describe, expect, test, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import db from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { Teams } from '@/lib/db/schema/core';
import { TeamKeys } from '@/lib/db/schema/entities';
import { Jobs } from '@/lib/db/schema/cam';
import { auth } from '@/lib/auth/server';
import { client } from '@/lib/aws';
import { POST, GET } from '@/app/api/demo/workspace/route';
const session = vi.spyOn(auth.api, 'getSession');
const storage = vi.spyOn(client, 'send');
let owner: string;
function request(options: { origin?: string; name?: string; filename?: string; text?: string } = {}) {
 const form = new FormData(); form.set('name', options.name ?? 'My test machine');
 form.set('post', new File([options.text ?? 'description = "Test only"; function onOpen() {}'], options.filename ?? 'test.cps'));
 return new NextRequest('http://localhost:3000/api/demo/workspace', { method: 'POST', headers: { origin: options.origin ?? 'http://localhost:3000' }, body: form });
}
beforeEach(async () => {
 owner = randomUUID(); await db.insert(user).values({ id: owner, email: owner + '@example.test', name: 'Demo test', emailVerified: true });
 session.mockResolvedValue({ user: { id: owner, emailVerified: true } } as never);
 storage.mockReset(); storage.mockResolvedValue({} as never);
});
describe('Private demo workspace creation', () => {
 test('requires sign-in and verified email', async () => {
  session.mockResolvedValue(null); expect((await POST(request())).status).toBe(401);
  session.mockResolvedValue({ user: { id: owner, emailVerified: false } } as never); expect((await POST(request())).status).toBe(403);
  expect(storage).not.toHaveBeenCalled();
 });
 test('rejects cross-origin setup and invalid posts', async () => {
  expect((await POST(request({ origin: 'https://other.example' }))).status).toBe(403);
  expect((await POST(request({ filename: 'post.exe' }))).status).toBe(422);
  expect((await POST(request({ text: 'not a Fusion post' }))).status).toBe(422);
  expect(storage).not.toHaveBeenCalled();
 });
 test('copies preset into owner-only team; retries do not overwrite or create jobs/keys', async () => {
  const original = (await db.insert(Teams).values({ owner, name: 'Working team' }).returning())[0];
  const result = await POST(request()); expect(result.status).toBe(201); const { id } = await result.json();
  const team = await db.query.Teams.findFirst({ where: eq(Teams.id, id), with: { teamMembers: true, materials: true, machines: true, tools: { with: { machines: true, materials: true } } } });
  expect(team?.owner).toBe(owner); expect(team?.teamMembers).toHaveLength(1); expect(team?.materials[0].name).toBe('AL 6061');
  expect(team?.tools[0].machines).toHaveLength(1); expect(team?.tools[0].materials).toHaveLength(1);
  expect(team?.machines[0].can_run_box_tubes).toBe(false);
  expect(await db.select().from(Jobs).where(eq(Jobs.team_id, id))).toHaveLength(0);
  expect(await db.select().from(TeamKeys).where(eq(TeamKeys.team_id, id))).toHaveLength(0);
  expect((await db.query.Teams.findFirst({ where: eq(Teams.id, original.id) }))?.name).toBe('Working team');
  const again = await POST(request()); expect(again.status).toBe(200); expect((await again.json()).id).toBe(id); expect(storage).toHaveBeenCalledTimes(2);
 });
 test('GET never reveals a different account workspace', async () => {
  const made = await POST(request()); const { id } = await made.json();
  const mine = await GET(new NextRequest('http://localhost:3000/api/demo/workspace')); expect((await mine.json()).workspace.id).toBe(id);
  session.mockResolvedValue({ user: { id: randomUUID(), emailVerified: true } } as never);
  expect((await (await GET(new NextRequest('http://localhost:3000/api/demo/workspace'))).json()).workspace).toBeNull();
 });
 test('storage failure rolls back database setup', async () => {
  const priorTools = (await db.query.Tools.findMany()).length;
  storage.mockRejectedValueOnce(new Error('storage unavailable'));
  const result = await POST(request()); expect(result.status).toBe(500);
  expect(await db.query.Teams.findMany({ where: eq(Teams.owner, owner) })).toHaveLength(0);
  expect(await db.query.Tools.findMany()).toHaveLength(priorTools);
 });
});
