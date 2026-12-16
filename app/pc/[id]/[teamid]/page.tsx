import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NestPrototype } from "./nest/NestPrototype";

/** A material's page: its parts nested onto sheets, sent to CAM a sheet at a time. */
export default function MaterialPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NestPrototype />
    </Suspense>
  );
}
