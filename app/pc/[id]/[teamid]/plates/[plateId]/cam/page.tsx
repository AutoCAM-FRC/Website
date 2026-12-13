import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { CamPage } from "../../../workspace/CamPage";

export default async function PlateCamPage({ params }: { params: Promise<{ plateId: string }> }) {
  const { plateId } = await params;
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CamPage plateId={Number(plateId)} />
    </Suspense>
  );
}
