// Passes the request path to the public layout (the <html lang> and the UI locale for /tr/… pages).
import { NextResponse, type NextRequest } from "next/server";

export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-site-path", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/((?!_next/|admin|api/|media/|favicon).*)"] };
