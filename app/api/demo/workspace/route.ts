import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth/server';
import { createDemoWorkspace, findDemoWorkspace } from '@/lib/demo/workspace';
export const runtime = 'nodejs';
const respond = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return respond({ error: 'Sign in to use your own parts.' }, 401);
  return respond({ workspace: await findDemoWorkspace(session.user.id) ?? null, emailVerified: session.user.emailVerified });
}
export async function POST(req: NextRequest) {
  const expected = new URL(process.env.BASE_URL ?? req.url).origin;
  if (req.headers.get('origin') !== expected) return respond({ error: 'Open setup on the AutoCAM site and try again.' }, 403);
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return respond({ error: 'Sign in to create your own workspace.' }, 401);
  if (!session.user.emailVerified) return respond({ error: 'Verify your email before creating a workspace.' }, 403);
  try {
    const existing = await findDemoWorkspace(session.user.id);
    if (existing) return respond({ id: existing.id, created: false });
    const reader = req.body?.getReader();
    if (!reader) return respond({ error: 'Choose your machine post (.cps).' }, 422);
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); return respond({ error: 'The upload is too large. Use a post file smaller than 1 MB.' }, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const form = await new Response(bytes.buffer, { headers: { 'Content-Type': req.headers.get('content-type') ?? '' } }).formData();
    const name = form.get('name'), file = form.get('post');
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) return respond({ error: 'Enter a machine name (1–80 characters).' }, 422);
    if (!(file instanceof File) || !/\.cps$/i.test(file.name) || file.size < 1 || file.size > 1024 * 1024) return respond({ error: 'Choose a nonempty .cps post file smaller than 1 MB.' }, 422);
    const contents = await file.text();
    if (!/\bdescription\s*=/.test(contents) || !/\bfunction\s+onOpen\s*\(/.test(contents)) return respond({ error: 'This does not look like a Fusion .cps post. Export the correct post for your machine.' }, 422);
    const workspace = await createDemoWorkspace(session.user.id, name.trim(), new Uint8Array(await file.arrayBuffer()));
    return respond(workspace, workspace.created ? 201 : 200);
  } catch {
    return respond({ error: 'Workspace setup did not finish. Your working team is unchanged. Retry setup in a moment.' }, 500);
  }
}
