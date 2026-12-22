import withPWAInit from "@ducanh2912/next-pwa";
import path from "path";
import type { NextConfig } from "next";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  // จำหน้าที่เคยเปิดไว้ใช้ตอนออฟไลน์ (รวมหน้า /laws)
  cacheOnFrontEndNav: true,
  // ไม่รีโหลดหน้าเองตอนกลับมาออนไลน์ (กันโน้ตที่กำลังพิมพ์หาย)
  reloadOnOnline: false,
  fallbacks: { document: "/~offline" },
});

const securityHeaders = [
  {
    key: "X-DNS-Prefetch-Control",
    value: "on",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Frame-Options",
    value: "SAMEORIGIN",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default withPWA(nextConfig);
