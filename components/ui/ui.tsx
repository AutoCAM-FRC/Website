import type { ComponentProps, ReactNode } from "react";
import styles from "./ui.module.css";

const join = (...parts: Array<string | false | undefined>) =>
  parts.filter(Boolean).join(" ");

/** Standard dashboard page: title row, optional actions, content. */
export function Page({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{title}</h1>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function CardGrid(props: ComponentProps<"div">) {
  return <div {...props} className={join(styles.grid, props.className)} />;
}

export function Card({
  interactive,
  className,
  ...rest
}: ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      {...rest}
      className={join(styles.card, interactive && styles.interactive, className)}
    />
  );
}

export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{title}</p>
      {children}
    </div>
  );
}

export function Badge({
  accent,
  children,
}: {
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={join(styles.badge, accent && styles.badgeAccent)}>
      {children}
    </span>
  );
}

export { NoTeam } from "./NoTeam";
