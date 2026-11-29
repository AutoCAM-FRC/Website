import Link from "next/link";
import type { ComponentProps } from "react";
import styles from "./button.module.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const cx = (...c: Array<string | false | undefined>) => c.filter(Boolean).join(" ");

interface StyleProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Square button holding only an icon; requires an aria-label. */
  iconOnly?: boolean;
  /** Stretch to the container width (mobile form submits only). */
  block?: boolean;
}

/** The class list every button-shaped control in the app shares. */
export function buttonClass({ variant = "secondary", size = "md", iconOnly, block }: StyleProps = {}, extra?: string) {
  return cx(styles.button, styles[variant], styles[size], iconOnly && styles.iconOnly, block && styles.block, extra);
}

export function Button({
  variant,
  size,
  iconOnly,
  block,
  loading,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ComponentProps<"button"> & StyleProps & { loading?: boolean }) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, iconOnly, block }, className)}
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** A navigation link that looks like a button. */
export function LinkButton({
  variant,
  size,
  iconOnly,
  block,
  className,
  ...props
}: ComponentProps<typeof Link> & StyleProps) {
  return <Link {...props} className={buttonClass({ variant, size, iconOnly, block }, className)} />;
}

export function PrimaryButton(props: ComponentProps<typeof Button>) {
  return <Button variant="primary" {...props} />;
}

export function SecondaryButton(props: ComponentProps<typeof Button>) {
  return <Button variant="secondary" {...props} />;
}

export function GhostButton(props: ComponentProps<typeof Button>) {
  return <Button variant="ghost" {...props} />;
}

export function DangerButton(props: ComponentProps<typeof Button>) {
  return <Button variant="danger" {...props} />;
}
