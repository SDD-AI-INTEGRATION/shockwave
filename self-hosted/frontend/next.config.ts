import type { NextConfig } from "next";
const sites = process.env.SHOCKWAVE_SITES_UI === "1";
const config: NextConfig = {
  experimental: { proxyClientMaxBodySize: "21mb" },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      ...(sites ? [{
        source: "/fase-1/operations.html",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      }] : []),
    ];
  },
  async rewrites() {
    return {
      beforeFiles: sites ? [{ source: "/", destination: "/index.html" }] : [],
      afterFiles: [{
        source: "/api/:path*",
        destination: `${process.env.API_ORIGIN || "http://127.0.0.1:4000"}/api/:path*`,
      }],
      fallback: [],
    };
  },
};
export default config;
