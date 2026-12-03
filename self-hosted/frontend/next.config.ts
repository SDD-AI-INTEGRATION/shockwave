import type { NextConfig } from "next";
const sites = process.env.SHOCKWAVE_SITES_UI === "1";
const contentPolicy = `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'`;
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
          {
            key: "Content-Security-Policy",
            value: `${contentPolicy}; frame-ancestors 'none'`,
          },
        ],
      },
      ...(sites ? [{
        source: "/fase-1/operations.html",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: `${contentPolicy}; frame-ancestors 'self'` },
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
