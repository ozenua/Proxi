import type { NextConfig } from "next";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000";

const config: NextConfig = {
  // Proxy the API through the web origin so session cookies are first-party
  // and SameSite=Lax applies (PRD §40.4: HttpOnly cookie transport).
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` }];
  },
  async headers() {
    const privatePage = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/:path*", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "DENY" }] },
      { source: "/access", headers: privatePage },
      { source: "/portal/:path*", headers: privatePage },
      { source: "/reset-password", headers: privatePage },
    ];
  },
};

export default config;
