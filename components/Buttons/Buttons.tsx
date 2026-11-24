import { ComponentProps } from "react";
import styles from "./button.module.css";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const cx = (...c: Array<string | undefined>) => c.filter(Boolean).join(" ");

export function Button({
  variant = "secondary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...props} className={cx(styles.button, styles[variant], className)} />;
}

export function PrimaryButton(props: ComponentProps<"button">) {
  return <Button variant="primary" {...props} />;
}

export function SecondaryButton(props: ComponentProps<"button">) {
  return <Button variant="secondary" {...props} />;
}

export function GhostButton(props: ComponentProps<"button">) {
  return <Button variant="ghost" {...props} />;
}

export function DangerButton(props: ComponentProps<"button">) {
  return <Button variant="danger" {...props} />;
}
