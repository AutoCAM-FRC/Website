import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { CategoryHome } from "./CategoryHome";

export default function CategoryWorkspacePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CategoryHome />
    </Suspense>
  );
}
