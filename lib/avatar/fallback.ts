/**
 * Generated default avatar: initials on a background color that is stable per
 * user. Pure and shared by server and client.
 */

/** Text color drawn on every palette color (`--text-strong`). */
export const AVATAR_TEXT_COLOR = "#f5f5f5";

/**
 * Muted, distinct hues for the dark UI. Gold is left out on purpose: it marks
 * the primary action. Every entry keeps at least 4.5:1 contrast against
 * AVATAR_TEXT_COLOR (checked in fallback.test.ts).
 */
export const AVATAR_PALETTE: readonly string[] = [
  "#2f5d8a", // blue
  "#2e6b6b", // teal
  "#7a4a8c", // purple
  "#8a4b3c", // rust
  "#5b5fa8", // indigo
  "#85561c", // amber
  "#a34766", // raspberry
  "#3f7a3a", // green
  "#2f7487", // cyan
];

/** 32-bit FNV-1a hash: fast, stable across runtimes, well spread for short ids. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Background color for a user, the same on every render and every device. */
export function avatarColor(seed: string | null | undefined): string {
  if (!seed) return AVATAR_PALETTE[0];
  return AVATAR_PALETTE[hashString(seed) % AVATAR_PALETTE.length];
}

const LETTER = /\p{L}|\p{N}/u;

function firstGrapheme(word: string): string {
  const match = [...word].find((char) => LETTER.test(char));
  return match ?? "";
}

/**
 * Up to two initials: first and last word of the name ("Ada Lovelace" → "AL"),
 * else the start of the email's local part, else "?".
 */
export function avatarInitials(name?: string | null, email?: string | null): string {
  const words = (name ?? "")
    .split(/[\s._-]+/)
    .map(firstGrapheme)
    .filter(Boolean);
  if (words.length >= 2) return (words[0] + words[words.length - 1]).toLocaleUpperCase();
  if (words.length === 1) return words[0].toLocaleUpperCase();
  const local = (email ?? "").split("@")[0];
  const fromEmail = firstGrapheme(local);
  return fromEmail ? fromEmail.toLocaleUpperCase() : "?";
}

/** WCAG relative luminance of a #rrggbb color. */
export function relativeLuminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #rrggbb colors. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
