import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/jwt";

const PUBLIC_PATHS = ["/login", "/inactive", "/setup"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Webhook endpoint and auth endpoints handle their own verification
  if (
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/auth/")
  ) {
    return NextResponse.next();
  }

  const dbUrl = process.env.DATABASE_URL ?? "";
  const dbConfigured = Boolean(
    dbUrl &&
      !dbUrl.includes("user:password@ep-example") &&
      (dbUrl.startsWith("postgresql://") || dbUrl.startsWith("postgres://"))
  );

  if (!dbConfigured) {
    if (pathname !== "/setup" && !pathname.startsWith("/api/")) {
      return NextResponse.redirect(new URL("/setup", request.url));
    }
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;
  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  if (!session && !isPublic && !pathname.startsWith("/api/")) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/login";
    if (pathname !== "/") {
      redirectUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(redirectUrl);
  }

  if (session && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
