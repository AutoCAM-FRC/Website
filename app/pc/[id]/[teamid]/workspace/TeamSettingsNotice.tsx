"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { authClient } from "@/lib/auth/client";
import type { Material } from "@/app/types";
import styles from "./workspace.module.css";

interface TeamSettings {
  materials: Material[] | null;
  toolCount: number | null;
  isAdmin: boolean;
}

function useTeamSettings(teamId: string): TeamSettings | null {
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data } = await authClient.getSession();
        const email = data?.user?.email ?? null;
        const [materialsRes, toolsRes, membersRes] = await Promise.all([
          fetch(`/api/teams/${teamId}/materials`),
          fetch(`/api/teams/${teamId}/tools`),
          email ? fetch(`/api/teams/${teamId}/members`) : null,
        ]);
        const materials = materialsRes.ok ? ((await materialsRes.json()) as Material[]) : null;
        const toolCount = toolsRes.ok ? ((await toolsRes.json()) as unknown[]).length : null;
        let isAdmin = false;
        if (membersRes?.ok && email) {
          const members = (await membersRes.json()) as Array<{ email: string; admin: boolean; isOwner: boolean }>;
          const me = members.find((m) => m.email === email);
          isAdmin = Boolean(me?.admin || me?.isOwner);
        }
        if (active) setSettings({ materials, toolCount, isAdmin });
      } catch (err) {
        console.error("Error loading team settings data:", err);
        if (active) setSettings({ materials: null, toolCount: null, isAdmin: false });
      }
    })();
    return () => {
      active = false;
    };
  }, [teamId]);
  return settings;
}

/** CAM needs the material and at least one tool set up for the team; say so up front. */
export function TeamSettingsNotice({ teamId, material }: { teamId: string; material: string | undefined }) {
  const settings = useTeamSettings(teamId);
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!settings || !material) return null;
  const materialMissing = settings.materials !== null && !settings.materials.some((m) => m.name === material);
  const toolsMissing = settings.toolCount === 0;
  if (!materialMissing && !toolsMissing) return null;

  async function goToTeamSettings(tab: "Materials" | "Tools") {
    try {
      const res = await fetch("/api/teams");
      if (!res.ok) throw new Error("Teams failed");
      const teams = ((await res.json()) as { id: number }[]).sort((a, b) => a.id - b.id);
      const index = teams.findIndex((t) => t.id === Number.parseInt(teamId, 10));
      router.push(`/dashboard/settings/teams/${index >= 0 ? index : 0}?tab=${encodeURIComponent(tab)}`);
    } catch (err) {
      console.error("Error navigating to team settings:", err);
      router.push("/dashboard/settings/personal");
    }
  }

  async function addMaterial() {
    setError(null);
    setAdding(true);
    try {
      const res = await fetch(`/api/teams/${teamId}/materials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: material }),
      });
      if (!res.ok && res.status !== 409) {
        setError((await res.text()) || "Couldn’t add the material.");
        return;
      }
      await goToTeamSettings("Materials");
    } catch (err) {
      console.error("Error adding missing material:", err);
      setError("Couldn’t add the material.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className={styles.notice} role="status">
      <TriangleAlert aria-hidden className={styles.noticeIcon} />
      <div className={styles.noticeBody}>
        <p className={styles.noticeTitle}>Team settings needed before CAM</p>
        {materialMissing ? (
          <p className={styles.noticeText}>
            {settings.isAdmin ? (
              <>No team material is named <strong>{material}</strong>.</>
            ) : (
              <>This material isn’t in team settings. Ask a team admin to add it.</>
            )}
          </p>
        ) : null}
        {toolsMissing ? (
          <p className={styles.noticeText}>
            {settings.isAdmin ? "No tools are set up for this team." : "No tools are set up for this team. Ask a team admin to add them."}
          </p>
        ) : null}
        {error ? (
          <p className={styles.fieldError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {settings.isAdmin ? (
        <div className={styles.noticeActions}>
          {materialMissing ? (
            <Button size="sm" onClick={addMaterial} loading={adding}>
              Add material
            </Button>
          ) : null}
          {toolsMissing ? (
            <Button size="sm" onClick={() => goToTeamSettings("Tools")}>
              Add tools
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
