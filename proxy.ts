import { updateSession } from "@/lib/supabase/proxy";
import { isPreviewMisconfigured } from "@/lib/auth/staging-email-login";
import { isPublicTestingDemoAllowed } from "@/lib/auth/public-testing-demo";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // This exact public asset contains no user data and must work without cookies.
  if (request.nextUrl.pathname === "/offline.html") return NextResponse.next();
  // The public preview gallery contains only synthetic fixture data and has
  // no database mutations. Production and all other routes retain auth.
  const isDemoRoute = request.nextUrl.pathname === "/testing" ||
    request.nextUrl.pathname.startsWith("/testing/");
  if (isDemoRoute && isPublicTestingDemoAllowed()) {
    return NextResponse.next();
  }
  // Fail closed before any Supabase call if a preview accidentally points at production.
  if(isPreviewMisconfigured()){
    if(request.nextUrl.pathname==="/auth/login")return NextResponse.next();
    if(request.nextUrl.pathname.startsWith("/api/")||request.nextUrl.pathname==="/auth/testing/session")return new NextResponse("Testing configuration unavailable",{status:503});
    const url=request.nextUrl.clone();url.pathname="/auth/login";url.search="";
    return NextResponse.redirect(url);
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images - .svg, .png, .jpg, .jpeg, .gif, .webp
     * Feel free to modify this pattern to include more paths.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
