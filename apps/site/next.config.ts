import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@vamos-ui/react", "@vamos-ui/builder", "@vamos-ui/commerce-admin"],
  experimental: { optimizePackageImports: ["@vamos-ui/react"] },
  // Media is served by /media/[...key] (builder `mediaHandler`) from DATA_DIR; images are not
  // optimized by Next so the same URLs work on any host.
  images: { unoptimized: true },
  poweredByHeader: false,
  devIndicators: false,
  webpack(config) {
    // Same as apps/www: a kit dependency probes `React.Activity` (React >= 19.2) at runtime.
    config.module.strictExportPresence = false;
    config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, exportsPresence: "warn" } };
    return config;
  },
};

export default config;
