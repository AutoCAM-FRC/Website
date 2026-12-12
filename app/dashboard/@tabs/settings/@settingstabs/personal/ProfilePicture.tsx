"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Avatar } from "@/components/Avatar/Avatar";
import { publishMyAvatar, useMyAvatar } from "@/components/Avatar/useMyAvatar";
import { GhostButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { AVATAR_ACCEPT, AvatarValidationError, checkAvatarFileMeta } from "@/lib/avatar/upload";
import type { AvatarSource, MyAvatar } from "@/lib/avatar/resolve";
import ui from "../../settings.module.css";
import styles from "./personal.module.css";

const SOURCE_LABEL: Record<AvatarSource, string> = {
  upload: "Your uploaded picture.",
  sso: "Your Valor SSO picture.",
  initials: "Your initials. Upload a picture to replace them.",
};

type Busy = "upload" | "remove" | null;

async function sendAvatar(method: "POST" | "DELETE", body?: FormData): Promise<MyAvatar> {
  const response = await fetch("/api/user/avatar", { method, body });
  const result = (await response.json().catch(() => null)) as (MyAvatar & { message?: string }) | null;
  if (!response.ok || !result) throw new Error(result?.message ?? `Something went wrong (HTTP ${response.status}). Try again.`);
  return result;
}

/** Upload, replace or remove the signed-in user's profile picture. */
export function ProfilePicture({ name, email }: { name: string; email: string }) {
  const { avatar, error: loadError } = useMyAvatar();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function run(kind: Exclude<Busy, null>, action: () => Promise<MyAvatar>, done: (next: MyAvatar) => string) {
    setBusy(kind);
    setMessage(null);
    try {
      const next = await action();
      publishMyAvatar(next);
      setMessage({ type: "success", text: done(next) });
    } catch (err) {
      setMessage({ type: "error", text: err instanceof Error ? err.message : "Something went wrong. Try again." });
    } finally {
      setBusy(null);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      checkAvatarFileMeta(file);
    } catch (err) {
      setMessage({ type: "error", text: err instanceof AvatarValidationError ? err.message : "That file can't be used." });
      return;
    }
    const form = new FormData();
    form.append("file", file);
    const replacing = avatar?.source === "upload";
    void run("upload", () => sendAvatar("POST", form), () => (replacing ? "Picture replaced." : "Picture uploaded."));
  }

  function onRemove() {
    void run("remove", () => sendAvatar("DELETE"), (next) =>
      next.source === "sso" ? "Picture removed. Showing your Valor SSO picture." : "Picture removed. Showing your initials.");
  }

  const hasUpload = avatar?.source === "upload";

  return (
    <div className={ui.field}>
      <span className={ui.label} id="settings-picture-label">Picture</span>
      <div className={styles.pictureRow} aria-labelledby="settings-picture-label" role="group" aria-busy={busy !== null}>
        <Avatar
          name={avatar?.name || name}
          email={avatar?.email || email}
          seed={avatar?.userId}
          src={avatar?.src}
          size={64}
          className={avatar ? undefined : styles.pictureLoading}
        />
        <div className={styles.pictureBody}>
          <p className={ui.hint}>
            {avatar ? SOURCE_LABEL[avatar.source] : loadError ? "Couldn't load your picture." : "Loading your picture…"}
          </p>
          <div className={ui.actions}>
            <input
              ref={inputRef}
              type="file"
              accept={AVATAR_ACCEPT}
              className={styles.fileInput}
              onChange={onFile}
              tabIndex={-1}
              aria-hidden
            />
            <SecondaryButton
              size="sm"
              onClick={() => inputRef.current?.click()}
              loading={busy === "upload"}
              disabled={!avatar || busy !== null}
            >
              {busy === "upload" ? "Uploading…" : hasUpload ? "Replace picture" : "Upload picture"}
            </SecondaryButton>
            {hasUpload && (
              <GhostButton size="sm" onClick={onRemove} loading={busy === "remove"} disabled={busy !== null}>
                {busy === "remove" ? "Removing…" : "Remove picture"}
              </GhostButton>
            )}
          </div>
          <p className={styles.pictureMeta}>PNG, JPEG, WebP or GIF, up to 2 MB.</p>
        </div>
      </div>
      <p role="status" className={message?.type === "error" ? ui.error : ui.success}>
        {message?.text}
      </p>
    </div>
  );
}
