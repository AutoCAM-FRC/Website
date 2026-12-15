"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { NestPrototype } from "./nest/NestPrototype";
import { Workspace } from "./workspace/Workspace";

/**
 * The material's main page. Where the server sends true-shape layouts to the
 * Runner it's the nest; ?plate= and ?view= still open the plates workspace,
 * which links back. Elsewhere it's the plates workspace, as before.
 */
export function CategoryHome({ nestHome }: { nestHome: boolean }) {
  const params = useSearchParams();
  const pathname = usePathname();
  if (!nestHome) return <Workspace />;
  if (params.has("plate") || params.has("view")) return <Workspace nestHref={pathname} />;
  return <NestPrototype />;
}
