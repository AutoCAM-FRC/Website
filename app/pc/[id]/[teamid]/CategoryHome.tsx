"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { NestPrototype } from "./nest/NestPrototype";
import { Workspace } from "./workspace/Workspace";

/**
 * The material's main page: the nest. ?plate= and ?view= still open the
 * plates workspace, which links back.
 */
export function CategoryHome() {
  const params = useSearchParams();
  const pathname = usePathname();
  if (params.has("plate") || params.has("view")) return <Workspace nestHref={pathname} />;
  return <NestPrototype />;
}
