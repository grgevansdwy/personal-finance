import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The page was renamed; keep old links and bookmarks working.
  async redirects() {
    return [{ source: "/settings", destination: "/connections", permanent: true }];
  },
  // Every page here is per-user and dynamic, so we use the classic (non cache-components) model.
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
