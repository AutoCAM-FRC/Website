"use client";

import { useEffect, useState } from "react";
import type { MyAvatar } from "@/lib/avatar/resolve";

const EVENT = "autocam:my-avatar";

/** Tells every mounted useMyAvatar (sidebar, settings) that the picture changed. */
export function publishMyAvatar(avatar: MyAvatar): void {
  window.dispatchEvent(new CustomEvent<MyAvatar>(EVENT, { detail: avatar }));
}

export async function fetchMyAvatar(): Promise<MyAvatar> {
  const response = await fetch("/api/user/avatar", { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not load your picture (HTTP ${response.status})`);
  return (await response.json()) as MyAvatar;
}

/** The signed-in user's avatar, kept in sync across components. */
export function useMyAvatar(): { avatar: MyAvatar | null; error: string | null } {
  const [avatar, setAvatar] = useState<MyAvatar | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMyAvatar()
      .then((value) => { if (!cancelled) setAvatar(value); })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error(err);
        setError(err instanceof Error ? err.message : "Could not load your picture");
      });
    const onChange = (event: Event) => {
      setAvatar((event as CustomEvent<MyAvatar>).detail);
      setError(null);
    };
    window.addEventListener(EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT, onChange);
    };
  }, []);

  return { avatar, error };
}
