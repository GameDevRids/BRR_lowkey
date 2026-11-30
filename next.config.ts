import type { NextConfig } from "next";

// Headers that don't need a per-request nonce. The CSP is set in src/proxy.ts.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  {
    key: "Permissions-Policy",
    // Microphone is for voice notes and calls. No camera, location or contacts.
    value: "camera=(), geolocation=(), microphone=(self), payment=(), usb=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  // Off on purpose: nearly every page is per-user and private, and we never
  // want a server or shared cache holding another person's data.
  cacheComponents: false,
  poweredByHeader: false,
  experimental: {
    // Photos are up to 8 MB before re-encoding. Every other action stays small.
    serverActions: { bodySizeLimit: "9mb" },
    // Tabs open instantly: a visited or prefetched page is reused in the browser's
    // memory for 30 s (never in a shared cache: responses stay no-store). Actions
    // that change data call revalidatePath, which clears it at once.
    staleTimes: { dynamic: 30, static: 30 },
  },
  reactStrictMode: true,
  // The legal drafts are read from docs/legal at request time.
  outputFileTracingIncludes: { "/legal/[doc]": ["./docs/legal/**/*.md"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Pages and data must never be stored by browsers, proxies or the service worker.
      // Only hashed build assets, icons and the manifest may be cached.
      {
        source: "/((?!_next/static|icon|favicon|logo\.svg|apple-touch-icon|manifest.webmanifest).*)",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
