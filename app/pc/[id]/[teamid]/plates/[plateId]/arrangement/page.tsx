import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { ArrangementPage } from "../../../workspace/ArrangementPage";

export default async function PlateArrangementPage({ params }: { params: Promise<{ plateId: string }> }) {
  const { plateId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ArrangementPage plateId={Number(plateId)} />
    </Suspense>
  );
}
