import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The container runs the traced server from .next/standalone.
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    // The browser must re-check the worker script on every visit so a new version is found.
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }];
  },
  async redirects() {
    return [{ source: "/", destination: "/ko", permanent: false }];
  },
};

export default nextConfig;
