import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const rustApiOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_RUST_API_URL?.trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return ` ${parsed.origin}`;
    }
  } catch {
    // ignore malformed URL
  }
  return "";
})();

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com https://drive.google.com https://avatar.vercel.sh https://*.supabase.co https://i.ytimg.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://*.supabase.co wss://*.supabase.co${rustApiOrigin}${isDev ? " http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*" : ""}`,
  "media-src 'self' blob: data: https://*.supabase.co",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://w.soundcloud.com",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    const securityHeaders = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(self), geolocation=(), payment=()",
      },
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
    ];

    if (!isDev) {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains; preload",
      });
    }

    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "5mb",
    },
    optimizePackageImports: [
      "lucide-react",
      "recharts",
      "date-fns",
      "framer-motion",
      "@dnd-kit/core",
      "@dnd-kit/sortable",
      "@dnd-kit/utilities",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "drive.google.com",
      },
      {
        protocol: "https",
        hostname: "avatar.vercel.sh",
      },
    ],
  },
};

let exportedConfig: NextConfig = nextConfig;

if (!isDev) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const withPWAInit = require("@ducanh2912/next-pwa").default || require("@ducanh2912/next-pwa");
  const withPWA = withPWAInit({
    dest: "public",
    customWorkerSrc: "worker",
    register: true,
    extendDefaultRuntimeCaching: true,
    fallbacks: {
      document: "/offline",
    },
    workboxOptions: {
      disableDevLogs: true,
      skipWaiting: true,
      runtimeCaching: [
        {
          urlPattern: /\/api\/.*/i,
          handler: "NetworkOnly",
        },
        {
          urlPattern: /\/finance(\/.*)?$/i,
          handler: "NetworkOnly",
        },
        {
          urlPattern: /\/vault(\/.*)?$/i,
          handler: "NetworkOnly",
        },
        {
          urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
          handler: "NetworkOnly",
        },
      ],
    },
  });
  exportedConfig = withPWA(nextConfig);
}

export default exportedConfig;
