/** Reject cross-origin browser writes. Server-authenticated jobs have separate routes. */
export function isSameOriginWrite(request: Request): boolean {
  try {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return false;
    const origin = request.headers.get("origin");
    return origin !== null && origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

/** Accept only navigation destinations on the current origin. */
export function safeNotificationUrl(path: unknown, origin: string): string {
  const fallback = new URL("/transactions", origin).href;
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return fallback;
  try {
    const url = new URL(path, origin);
    return url.origin === origin ? url.href : fallback;
  } catch {
    return fallback;
  }
}
