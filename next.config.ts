import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["pg"],
  outputFileTracingIncludes: {
    "/api/orders/route": ["./src/emails/**/*.html"],
    "/api/orders/[id]/route": ["./src/emails/**/*.html"],
    "/api/orders/[id]/payment/route": ["./src/emails/**/*.html"],
    "/api/orders/[id]/email/route": ["./src/emails/**/*.html"],
    "/api/design/[token]/submit/route": ["./src/emails/**/*.html"],
  },
  // 127.0.0.1 is a different host from localhost, which the dev server blocks
  // unless it is listed here. That block stops the page from hydrating.
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
