import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SIGNED_IN_ONLY = ["/home", "/onboarding", "/locked", "/profile", "/chats", "/games", "/safety", "/admin"];
const SIGNED_OUT_ONLY = ["/join"];

// LiveKit signalling (WebSocket + HTTPS). LiveKit Cloud also connects to
// regional subdomains of the project host, so allow those too.
function liveKitSources(): string {
  const raw = process.env.LIVEKIT_URL;
  if (!raw || !/^wss:\/\//.test(raw)) return "";
  const host = new URL(raw).host;
  const hosts = host.endsWith(".livekit.cloud") ? [host, "*.livekit.cloud"] : [host];
  return hosts.flatMap((h) => [`wss://${h}`, `https://${h}`]).join(" ");
}

function contentSecurityPolicy(nonce: string, supabaseUrl: string) {
  const isDev = process.env.NODE_ENV === "development";
  const supabase = new URL(supabaseUrl);
  const wss = `wss://${supabase.host}`;
  const livekit = liveKitSources();
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // The dev server injects <style> tags for hot reload without a nonce.
    isDev ? "style-src-elem 'self' 'unsafe-inline'" : `style-src-elem 'self' 'nonce-${nonce}'`,
    // Inline style attributes only (card colours). No inline <style> without the nonce.
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data: ${supabase.origin}`,
    `media-src 'self' blob: ${supabase.origin}`,
    "font-src 'self'",
    `connect-src 'self' ${supabase.origin} ${wss}${livekit ? ` ${livekit}` : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, supabaseUrl || "https://invalid.supabase.co");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  let response = NextResponse.next({ request: { headers: requestHeaders } });
  let signedIn = false;

  if (supabaseUrl && supabaseKey) {
    const supabase = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet, headers) => {
          for (const { name, value } of toSet) request.cookies.set(name, value);
          response = NextResponse.next({ request: { headers: requestHeaders } });
          for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
          for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
        },
      },
    });
    // Refreshes the session if needed and verifies the JWT.
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
  }

  // Optimistic redirects only. Every page and action checks again on the server,
  // and the database enforces access with RLS.
  const path = request.nextUrl.pathname;
  const redirectTo = (to: string) => {
    const r = NextResponse.redirect(new URL(to, request.url));
    for (const c of response.cookies.getAll()) r.cookies.set(c);
    r.headers.set("Content-Security-Policy", csp);
    return r;
  };
  if (!signedIn && SIGNED_IN_ONLY.some((p) => path.startsWith(p))) return redirectTo("/join");
  if (signedIn && SIGNED_OUT_ONLY.some((p) => path.startsWith(p))) return redirectTo("/home");

  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|icon|favicon|logo|apple-touch-icon|manifest.webmanifest|sw.js).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
