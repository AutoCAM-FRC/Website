import { redirect } from "next/navigation";

// Pending work is managed on the Queue page; this route is kept for old links.
export default function Jobs(): never {
  redirect("/dashboard/queue");
}
