"use client";

import { useRouter } from "next/navigation";
import { PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { EmptyState } from "./ui";

/** Shown by every dashboard tab when the user belongs to no team. */
export function NoTeam() {
  const router = useRouter();
  return (
    <EmptyState title="No team yet">
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        <PrimaryButton onClick={() => router.push("/dashboard/settings/newteam")}>
          Create a team
        </PrimaryButton>
        <SecondaryButton onClick={() => router.push("/dashboard/settings/jointeam")}>
          Join a team
        </SecondaryButton>
      </div>
    </EmptyState>
  );
}
