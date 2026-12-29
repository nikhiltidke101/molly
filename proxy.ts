import { NextResponse,type NextRequest } from "next/server";
import { isOwner } from "./lib/session";

export async function proxy(request:NextRequest) {
  if(await isOwner(request.headers)) return NextResponse.next();
  if(request.method!=="GET" || request.nextUrl.pathname.startsWith("/api/"))
    return new NextResponse("Sign in required",{status:401});
  return NextResponse.redirect(new URL("/sign-in",request.url));
}

export const config={
  matcher:["/((?!_next/static|_next/image|icon.svg|favicon.ico|sign-in$|eve/|_eve_internal/).*)"],
};
