import type { NextConfig } from "next";

const baseCsp = [
  "default-src 'self'",
  // static.cloudflareinsights.com: Cloudflare Web Analytics, injected by the
  // edge. It replaced Vercel Speed Insights (the site is not on Vercel, so its
  // scripts 404ed) as the source of real-user speed numbers.
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.supabase.co https://pub-b96af5a8f7044337bcb17a51b3fd4a60.r2.dev https://*.google.com https://*.gstatic.com`,
  "worker-src 'self' blob:",
  // *.r2.cloudflarestorage.com is the S3 API endpoint teachers PUT large
  // lecture files to with a presigned URL, bypassing the 4.5 MB serverless cap.
  // blob: lets the worksheet preview read the PDF it just built in the browser.
  `connect-src 'self' blob: https://cloudflareinsights.com https://*.supabase.co wss://*.supabase.co https://pub-b96af5a8f7044337bcb17a51b3fd4a60.r2.dev https://*.r2.cloudflarestorage.com https://accounts.google.com https://*.googleapis.com https://*.google.com`,
  `frame-src 'self' blob: https://accounts.google.com https://*.supabase.co https://pub-b96af5a8f7044337bcb17a51b3fd4a60.r2.dev https://*.google.com`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  trailingSlash: false,
  serverExternalPackages: [
    "canvas",
    "@xenova/transformers",
    "pdf-to-png-converter",
    "sharp",
  ],
  experimental: {
    optimizePackageImports: ["recharts", "@supabase/supabase-js", "pdf-lib", "zod"],
  },
  // The prebuild papers-index snapshot (src/generated/papers-index.json) is read
  // with fs at runtime by on-demand past-papers renders (Cambridge deep pages),
  // so it must be traced into those function bundles. Missing file = DB fallback.
  outputFileTracingIncludes: {
    "/past-papers/**": ["./src/generated/**"],
  },
  compress: true,
  productionBrowserSourceMaps: false,
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256],
    minimumCacheTTL: 31536000,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        // Store book covers. Already allowed by img-src in the CSP above; this
        // is what lets next/image resize and re-encode them, which matters
        // because the source is a 150 dpi render of a print cover.
        protocol: "https",
        hostname: "*.r2.dev",
      },
    ],
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-XSS-Protection", value: "1; mode=block" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      {
        // Every path except the two that set the Supabase session cookie. Those
        // already send ~5 KB of Set-Cookie (two chunks for a Google user), and
        // the extra ~2.4 KB of CSP pushed the header block past the reverse
        // proxy's buffer, so sign-in failed with a Cloudflare 502. They are
        // redirects/JSON, where a CSP protects nothing.
        source: "/((?!auth/|api/auth/).*)",
        headers: [{ key: "Content-Security-Policy", value: baseCsp }],
      },
      {
        source: "/api/worksheets/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: baseCsp.replace("frame-ancestors 'none'", "frame-ancestors 'self'") },
        ],
      },
      {
        source: "/icon.svg",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        source: "/favicon.ico",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      // Cache static SEO pages for better Core Web Vitals
      {
        source: "/:path(edexcel-past-papers|edexcel-igcse-past-papers|edexcel-a-level-past-papers|edexcel-worksheets|cambridge-past-papers|cambridge-igcse-past-papers|cambridge-a-level-past-papers|subjects|about|privacy|terms|contact)",
        headers: [
          { key: "Cache-Control", value: "public, s-maxage=3600, stale-while-revalidate=86400" },
        ],
      },
      // Cache all past-papers routes at the CDN edge (ISR revalidates at origin)
      {
        source: "/past-papers/:path*",
        headers: [
          { key: "Cache-Control", value: "public, s-maxage=3600, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Host canonicalization: the old domain grademax.me (apex or www) and the
      // grademax.org apex → www.grademax.org, the canonical host since the domain
      // move (9 Nov 2026). nginx should do the .me → .org move in one hop too;
      // this is the fallback when a request reaches the app. nginx forwards the
      // real Host. /api and /auth stay on the host they were called on: POSTs
      // (MCP, webhooks) break on a redirect, and the PKCE cookie of a sign-in
      // started on one host lives on that host.
      {
        source: "/:path((?!api/|auth/).*)",
        // `value` is an anchored regex, hence the escaped dots and the group.
        has: [{ type: "host", value: "(?:(?:www\\.)?grademax\\.me|grademax\\.org)" }],
        destination: "https://www.grademax.org/:path",
        permanent: true,
      },
      // IGCSE Chemistry topic pages moved to the Pearson 4CH1 sub-topics (18 Nov 2026);
      // each old 4CH0-style slug goes to the sub-topic that now holds its content.
      ...Object.entries({
        "atoms-elements-compounds": "elements-compounds-mixtures",
        "relative-formula-masses-moles": "chemical-formulae-equations-calculations",
        "chemical-formulae-equations": "chemical-formulae-equations-calculations",
        "ionic-compounds": "ionic-bonding",
        "covalent-substances": "covalent-bonding",
        "metallic-crystals": "metallic-bonding",
        "oxygen-and-oxides": "gases-in-the-atmosphere",
        "sulfur-and-sulfur-dioxide": "crude-oil",
        "nitrogen-and-ammonia": "reversible-reactions-equilibria",
        "metals-and-alloys": "extraction-and-uses-of-metals",
        "extraction-of-metals": "extraction-and-uses-of-metals",
        "making-salts": "acids-bases-salt-preparations",
        "tests-ions-gases": "chemical-tests",
        "ethanol": "alcohols",
        "carboxylic-acids-esters": "carboxylic-acids",
        "polymerisation": "synthetic-polymers",
      }).map(([from, to]) => ({
        source: `/subjects/igcse/chemistry/${from}`,
        destination: `/subjects/igcse/chemistry/${to}`,
        permanent: true,
      })),
      { source: "/subjects/igcse/chemistry/:old(water|industrial-chemistry)", destination: "/subjects/igcse/chemistry", permanent: true },
      // Legacy subject-level paper URLs (/past-papers/physics/paper-1) still earn
      // impressions but now 404 because "paper-1" is not a year.
      { source: "/past-papers/:subject/:paper(paper-\\d+)", destination: "/past-papers/:subject", permanent: true },
      // Catch common misspellings & alternate search patterns
      // The IGCSE "Mechanics 1" listing was a duplicate of IAL M1 (see src/lib/subjects.ts).
      { source: "/past-papers/igcse-mechanics-1/:rest*", destination: "/past-papers/mechanics-1/:rest*", permanent: true },
      { source: "/subjects/igcse/igcse-mechanics-1/:rest*", destination: "/subjects/ial/mechanics-1/:rest*", permanent: true },
      { source: "/pastpapers", destination: "/past-papers", permanent: true },
      { source: "/past_papers", destination: "/past-papers", permanent: true },
      { source: "/worksheets", destination: "/edexcel-worksheets", permanent: true },
      { source: "/worksheet-generator", destination: "/generate", permanent: true },
      // Maths B is now sold only as the two-volume set (migration 31)
      { source: "/store/mathematics-b-part-1", destination: "/store/mathematics-b", permanent: true },
      { source: "/store/mathematics-b-part-2", destination: "/store/mathematics-b", permanent: true },
      // Redirect trailing slashes for consistency
      { source: "/:path+/", destination: "/:path+", permanent: true },
    ];
  },
};

export default nextConfig;
