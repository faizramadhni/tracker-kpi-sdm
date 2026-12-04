import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Izinkan modul built-in node:sqlite digunakan di server components & API routes
  serverExternalPackages: ["node:sqlite"],
};

export default nextConfig;
