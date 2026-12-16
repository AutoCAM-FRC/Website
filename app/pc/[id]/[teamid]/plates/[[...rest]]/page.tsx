import { redirect } from "next/navigation";

/** Old links to a plate's arrangement or CAM page: plates are sheets on the material's page now. */
export default async function OldPlateAddress({ params }: { params: Promise<{ id: string; teamid: string }> }) {
  const { id, teamid } = await params;
  redirect(`/pc/${id}/${teamid}`);
}
