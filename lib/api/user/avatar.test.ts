import { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import db from "@/lib/db";
import { auth } from "@/lib/auth/server";
import { client } from "@/lib/aws";
import { user } from "@/lib/db/schema/auth";
import { Teams } from "@/lib/db/schema/core";
import { TeamMembers } from "@/lib/db/schema/entities";
import { DELETE, GET, GET_IMAGE, POST } from "./avatar";

const BASE = "http://localhost:3000";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const noParams = { params: Promise.resolve(undefined) };
const idParams = (id: string) => ({ params: Promise.resolve({ id }) });

const session = vi.spyOn(auth.api, "getSession");
const s3 = vi.spyOn(client, "send");

async function signedIn(fields: Partial<typeof user.$inferInsert> = {}) {
  const id = randomUUID();
  const [person] = await db.insert(user)
    .values({ id, name: "Ada Lovelace", email: `${id}@example.test`, emailVerified: true, ...fields })
    .returning();
  session.mockResolvedValue({ user: person, session: {} } as never);
  return person;
}

function upload(bytes: Uint8Array<ArrayBuffer>, type = "image/png") {
  const form = new FormData();
  form.append("file", new File([bytes], "me.png", { type }));
  return new NextRequest(`${BASE}/api/user/avatar`, { method: "POST", body: form });
}

const json = async (response: Response) => response.json();
const sent = (kind: typeof PutObjectCommand | typeof DeleteObjectCommand) =>
  s3.mock.calls.map(([command]) => command).filter((command) => command instanceof kind);

beforeEach(() => {
  s3.mockReset();
  s3.mockResolvedValue({} as never);
  session.mockReset();
  session.mockResolvedValue(null);
});

describe("/api/user/avatar", () => {
  test("shows initials for a user with no picture", async () => {
    await signedIn();
    const body = await json(await GET(new NextRequest(`${BASE}/api/user/avatar`), noParams));
    expect(body).toMatchObject({ src: null, source: "initials", hasSsoImage: false });
  });

  test("shows the Valor SSO picture when one is stored", async () => {
    await signedIn({ ssoImage: "https://login.valor6800.com/media/ada.png" });
    const body = await json(await GET(new NextRequest(`${BASE}/api/user/avatar`), noParams));
    expect(body).toMatchObject({ src: "https://login.valor6800.com/media/ada.png", source: "sso", hasSsoImage: true });
  });

  test("uploads, replaces and removes a picture", async () => {
    const me = await signedIn({ ssoImage: "https://login.valor6800.com/media/ada.png" });

    const first = await POST(upload(PNG), noParams);
    expect(first.status).toBe(200);
    const uploaded = await json(first);
    expect(uploaded.source).toBe("upload");
    expect(uploaded.src).toMatch(new RegExp(`^/api/user/avatar/${me.id}\\?v=`));
    const firstKey = (await db.query.user.findFirst({ where: eq(user.id, me.id) }))!.avatarKey!;
    expect(firstKey).toMatch(new RegExp(`^users/${me.id}/avatar/`));
    expect(sent(PutObjectCommand)[0].input).toMatchObject({ Key: firstKey, ContentType: "image/png", ACL: "private" });

    const replaced = await json(await POST(upload(PNG), noParams));
    expect(replaced.src).not.toBe(uploaded.src);
    expect(sent(DeleteObjectCommand).map((c) => (c.input as { Key?: string }).Key)).toEqual([firstKey]);

    const removed = await json(await DELETE(new NextRequest(`${BASE}/api/user/avatar`, { method: "DELETE" }), noParams));
    expect(removed).toMatchObject({ source: "sso", src: "https://login.valor6800.com/media/ada.png" });
    expect((await db.query.user.findFirst({ where: eq(user.id, me.id) }))!.avatarKey).toBeNull();
  });

  test("rejects invalid uploads without touching storage", async () => {
    await signedIn();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");
    expect((await POST(upload(svg, "image/svg+xml"), noParams)).status).toBe(415);
    expect((await POST(upload(svg, "image/png"), noParams)).status).toBe(415);
    expect((await POST(upload(new Uint8Array(2 * 1024 * 1024 + 1)), noParams)).status).toBe(413);
    expect((await POST(new NextRequest(`${BASE}/api/user/avatar`, { method: "POST", body: new FormData() }), noParams)).status).toBe(422);
    expect(sent(PutObjectCommand)).toHaveLength(0);
  });

  test("requires a signed-in user", async () => {
    expect((await GET(new NextRequest(`${BASE}/api/user/avatar`), noParams)).status).toBe(401);
    expect((await POST(upload(PNG), noParams)).status).toBe(401);
  });
});

describe("/api/user/avatar/[id]", () => {
  async function ownerWithPicture() {
    const owner = await signedIn();
    await POST(upload(PNG), noParams);
    s3.mockImplementation(async (command) => command instanceof GetObjectCommand
      ? { Body: { transformToByteArray: async () => PNG }, ContentType: "image/png" } as never
      : {} as never);
    return (await db.query.user.findFirst({ where: eq(user.id, owner.id) }))!;
  }

  test("serves the picture to its owner and teammates, with safe headers", async () => {
    const owner = await ownerWithPicture();
    const [team] = await db.insert(Teams).values({ owner: owner.id, name: "Valor" }).returning();
    await db.insert(TeamMembers).values({ team_id: team.id, user_id: owner.id });
    const version = owner.avatarKey!.split("/").pop();

    const own = await GET_IMAGE(new NextRequest(`${BASE}/api/user/avatar/${owner.id}?v=${version}`), idParams(owner.id));
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toBe("image/png");
    expect(own.headers.get("x-content-type-options")).toBe("nosniff");
    expect(own.headers.get("cache-control")).toContain("immutable");

    const mate = await signedIn({ name: "Teammate" });
    await db.insert(TeamMembers).values({ team_id: team.id, user_id: mate.id });
    expect((await GET_IMAGE(new NextRequest(`${BASE}/api/user/avatar/${owner.id}`), idParams(owner.id))).status).toBe(200);
  });

  test("hides the picture from users who share no team", async () => {
    const owner = await ownerWithPicture();
    await signedIn({ name: "Stranger" });
    expect((await GET_IMAGE(new NextRequest(`${BASE}/api/user/avatar/${owner.id}`), idParams(owner.id))).status).toBe(404);
  });
});
