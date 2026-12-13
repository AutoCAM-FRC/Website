"use client";

import { useState, type CSSProperties } from "react";
import { avatarColor, avatarInitials, AVATAR_TEXT_COLOR } from "@/lib/avatar/fallback";
import styles from "./Avatar.module.css";

export interface AvatarProps {
  /** Display name; also the source of the initials. */
  name?: string | null;
  /** Used for initials when there is no name. */
  email?: string | null;
  /** Stable per-user value (the user id) that picks the initials color. */
  seed?: string | null;
  /** Picture URL; null or a picture that fails to load shows initials. */
  src?: string | null;
  /** Diameter in CSS pixels. */
  size?: number;
  /** Hide from assistive tech when the name is already next to it. */
  decorative?: boolean;
  className?: string;
}

/**
 * A user's picture: uploaded image, Valor SSO image, or initials on a color
 * that is stable per user. Self-contained so it can sit in any layout.
 */
export function Avatar({ name, email, seed, src, size = 32, decorative = false, className }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = !!src && failedSrc !== src;
  const label = name || email || "User";
  const style = {
    "--avatar-size": `${size}px`,
    "--avatar-bg": avatarColor(seed ?? email ?? name),
    "--avatar-fg": AVATAR_TEXT_COLOR,
  } as CSSProperties;
  const a11y = decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label };

  return (
    <span className={`${styles.avatar} ${className ?? ""}`} style={style} data-source={showImage ? "image" : "initials"} {...a11y}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- external SSO hosts and data URIs; next/image would need every host configured
        <img
          className={styles.image}
          src={src}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          decoding="async"
          draggable={false}
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span className={styles.initials} aria-hidden>{avatarInitials(name, email)}</span>
      )}
    </span>
  );
}

export default Avatar;
