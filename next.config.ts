import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pin the project root so a stray package-lock.json in a parent folder
  // (for example C:\\Users\\you\\package-lock.json) cannot confuse Turbopack.
  turbopack: { root: path.resolve(process.cwd()) },
};

export default nextConfig;
