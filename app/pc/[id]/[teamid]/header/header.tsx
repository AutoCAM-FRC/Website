import { ArrowLeft } from "lucide-react";
import { LinkButton } from "@/components/Buttons/Buttons";
import styles from "./header.module.css";

interface HeaderProps {
  teamid: string;
  material: string | undefined;
  thickness: number | undefined;
}

/** Workspace title row: back to Plates, then the stock this workspace cuts. */
export function Header({ teamid, material, thickness }: HeaderProps) {
  const hasThickness = typeof thickness === "number" && Number.isFinite(thickness);
  return (
    <header className={styles.header}>
      <LinkButton
        href={`/dashboard/plates?team=${teamid}`}
        variant="ghost"
        size="sm"
        className={styles.back}
      >
        <ArrowLeft aria-hidden="true" />
        Plates
      </LinkButton>
      <h1 className={styles.title}>
        <span>{material ?? "Loading material"}</span>
        {hasThickness ? (
          <>
            <span className={styles.dot} aria-hidden="true">
              ·
            </span>
            <span className={styles.thickness}>
              <span className="num">{thickness}</span> in
            </span>
          </>
        ) : null}
      </h1>
    </header>
  );
}
