import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { BoxTubeCamPage } from "../../BoxTubeCamPage";

export default async function TubeCamRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <BoxTubeCamPage tubeId={Number(id)} />
    </Suspense>
  );
}
