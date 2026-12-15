import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NestPrototype } from "./NestPrototype";

/** Prototype: nest parts onto sheets in the browser. Read-only; nothing saves. */
export default function NestPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NestPrototype />
    </Suspense>
  );
}
