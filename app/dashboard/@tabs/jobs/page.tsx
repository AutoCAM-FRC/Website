import { redirect } from "next/navigation";

// Kept for old links; jobs are followed on each material's nest page now.
export default function Jobs(): never {
  redirect("/dashboard/plates");
}
