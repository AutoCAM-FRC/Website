import { WorkspaceProvider } from "./workspace/WorkspaceProvider";

/** One workspace state for the category, shared by its plate, arrangement and CAM pages. */
export default async function CategoryWorkspaceLayout({
  params,
  children,
}: {
  params: Promise<{ id: string; teamid: string }>;
  children: React.ReactNode;
}) {
  const { id, teamid } = await params;
  return (
    <WorkspaceProvider categoryId={id} teamId={teamid}>
      {children}
    </WorkspaceProvider>
  );
}
