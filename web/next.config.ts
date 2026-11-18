import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The container runs the traced server from .next/standalone.
  output: "standalone",
  poweredByHeader: false,
  async redirects() {
    return [{ source: "/", destination: "/ko", permanent: false }];
  },
};

export default nextConfig;
