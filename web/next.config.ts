import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const webRoot = path.dirname(fileURLToPath(import.meta.url));
const isDesktopExport = process.env.NEXT_OUTPUT_MODE === "export";

const nextConfig: NextConfig = {
  turbopack: {
    root: webRoot,
  },
  ...(isDesktopExport && {
    output: "export",
    images: {
      unoptimized: true,
    },
  }),
};

export default nextConfig;
