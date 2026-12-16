import { redirect } from "next/navigation";

/** The nest used to live at …/nest; it is the material's page now. */
export default async function OldNestAddress({ params }: { params: Promise<{ id: string; teamid: string }> }) {
  const { id, teamid } = await params;
  redirect(`/pc/${id}/${teamid}`);
}
