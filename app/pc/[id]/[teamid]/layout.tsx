import { WorkspaceProvider } from "./workspace/WorkspaceProvider";

/** The material and its parts, shared by everything on its page. */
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
