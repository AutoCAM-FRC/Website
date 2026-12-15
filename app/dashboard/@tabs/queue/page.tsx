import { redirect } from "next/navigation";

// The Queue page is gone; kept for old links. Jobs are followed on each material's nest page.
export default function Queue(): never {
  redirect("/dashboard/plates");
}
