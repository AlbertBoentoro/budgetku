import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasEnvVars } from "../utils";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  // If the env vars are not set, skip proxy check. You can remove this
  // once you setup the project.
  if (!hasEnvVars) {
    return new NextResponse("Service unavailable", { status: 503 });
  }

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not run code between createServerClient and
  // supabase.auth.getClaims(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: If you remove getClaims() and you use server-side rendering
  // with the Supabase client, your users may be randomly logged out.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;
  const pathname = request.nextUrl.pathname;
  const isPublicRequest =
    pathname === "/" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/api/cron/") ||
    pathname === "/service-worker.js" ||
    // The PWA manifest holds no user data, and browsers also fetch it on the
    // public pages (/, login), so it must not redirect to /auth/login.
    pathname === "/manifest.webmanifest";

  if (!user && !isPublicRequest) {
    // no user, potentially respond by redirecting the user to the login page
    const url = request.nextUrl.clone();
    url.pathname = "/auth/login";
    return NextResponse.redirect(url);
  }

  // Supabase-issued AAL, never user-editable metadata. The database also
  // independently enforces enrolled-account MFA for protected financial data.
  if (user && !isPublicRequest && user.aal !== "aal2") {
    const { data: assurance, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) return new NextResponse("Security verification unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
    if (assurance?.nextLevel === "aal2" && assurance.currentLevel !== "aal2") {
      if (pathname.startsWith("/api/")) return NextResponse.json({error:"Verifikasi authenticator diperlukan."},{status:403,headers:{"Cache-Control":"no-store"}});
      const url=request.nextUrl.clone(); url.pathname="/auth/security"; url.search="";
      const response=NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach(c=>response.cookies.set(c));
      response.headers.set("Cache-Control","private, no-store");
      return response;
    }
  }

  // Authenticated responses contain private financial data. Never let shared
  // caches persist them; keep public assets and unauthenticated pages unchanged.
  if (user && !isPublicRequest) {
    supabaseResponse.headers.set("Cache-Control", "private, no-store");
  }

  // IMPORTANT: You *must* return the supabaseResponse object as it is.
  // If you're creating a new response object with NextResponse.next() make sure to:
  // 1. Pass the request in it, like so:
  //    const myNewResponse = NextResponse.next({ request })
  // 2. Copy over the cookies, like so:
  //    myNewResponse.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object to fit your needs, but avoid changing
  //    the cookies!
  // 4. Finally:
  //    return myNewResponse
  // If this is not done, you may be causing the browser and server to go out
  // of sync and terminate the user's session prematurely!

  return supabaseResponse;
}
