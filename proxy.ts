import { NextRequest, NextResponse } from "next/server";
import { getAppSession } from "./lib/auth/session";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (["/verify-email", "/forgot-password", "/reset-password"].includes(path) || path === "/demo" || path.startsWith("/demo/") || path.startsWith("/demo-assets/") || path.startsWith("/step-engine/") || path === "/tube-step-worker.js") return NextResponse.next();
  const session = await getAppSession(request.headers);
  const userId=session?.user.id;
  if (["/login", "/signup"].some(p => request.nextUrl.pathname.startsWith(p))) {
    if (userId&&!session?.guest)
      return NextResponse.redirect(new URL(request.nextUrl.searchParams.get("keepDemo") === "1" ? "/demo/keep" : request.nextUrl.searchParams.get("demo") === "1" ? "/demo" : "/dashboard", process.env.BASE_URL));
    return NextResponse.next();
  }
  if (userId) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", process.env.BASE_URL));
}

export const config = {
  matcher: [
    "/((?!$|_next/|index/|auth|api).*)"
  ]
}