import { Suspense } from "react";
import { connection } from "next/server";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { trueShapeLayoutsEnabled } from "@/lib/api/jobValidation";
import { CategoryHome } from "./CategoryHome";

export default async function CategoryWorkspacePage() {
  // Read the flag when the page is asked for, not when it's built.
  await connection();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoryHome nestHome={trueShapeLayoutsEnabled()} />
    </Suspense>
  );
}
