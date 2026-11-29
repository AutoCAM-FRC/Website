import { and, eq } from 'drizzle-orm';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import db from '@/lib/db';
import { user } from '@/lib/db/schema/auth';
import { Teams, Materials } from '@/lib/db/schema/core';
import { TeamMembers } from '@/lib/db/schema/entities';
import { Machines, Tools, ToolMaterials, ToolMachines, PartCategories } from '@/lib/db/schema/cam';
import { client } from '@/lib/aws';
export const DEMO_MARKER = '/demo-assets/workspace-v1.svg';
export async function findDemoWorkspace(owner: string) {
  return db.query.Teams.findFirst({ where: and(eq(Teams.owner, owner), eq(Teams.logo, DEMO_MARKER)), columns: { id: true } });
}
export async function createDemoWorkspace(owner: string, machineName: string, post: Uint8Array) {
  const uploaded: string[] = [];
  try {
    return await db.transaction(async tx => {
      // Serialize creation per account; retries never create duplicate workspaces.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, owner)).for('update');
      const prior = await tx.query.Teams.findFirst({ where: and(eq(Teams.owner, owner), eq(Teams.logo, DEMO_MARKER)) });
      if (prior) return { id: prior.id, created: false };
      const [team] = await tx.insert(Teams).values({ owner, name: 'AutoCAM Demo Workspace', logo: DEMO_MARKER }).returning();
      await tx.insert(TeamMembers).values({ team_id: team.id, user_id: owner, admin: true });
      const [material] = await tx.insert(Materials).values({ team_id: team.id, name: 'AL 6061' }).returning();
      await tx.insert(PartCategories).values({ team_id: team.id, material: 'AL 6061', thickness: 0.125 });
      const [machine] = await tx.insert(Machines).values({ team_id: team.id, name: machineName, can_run_plates: true, can_run_box_tubes: false }).returning();
      const [tool] = await tx.insert(Tools).values({ team_id: team.id, name: 'AluminumIQ example tools', default_selected: true }).returning();
      await tx.insert(ToolMaterials).values({ tool_id: tool.id, material_id: material.id });
      await tx.insert(ToolMachines).values({ tool_id: tool.id, machine_id: machine.id });
      const library = await readFile(path.join(process.cwd(), 'public/demo-assets/aluminum-iq-tools.json'));
      for (const item of [{ key: `teams/${team.id}/machines/${machine.id}`, body: post, type: 'text/plain' }, { key: `teams/${team.id}/tools/${tool.id}`, body: library, type: 'application/json' }]) {
        uploaded.push(item.key);
        await client.send(new PutObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: item.key, ACL: 'private', Body: item.body, ContentType: item.type }));
      }
      return { id: team.id, created: true };
    });
  } catch (error) {
    await Promise.allSettled(uploaded.map(Key => client.send(new DeleteObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key }))));
    throw error;
  }
}
