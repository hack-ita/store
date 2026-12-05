import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.hoplix.com',
        port: '',
        pathname: '/v1/preview/**',
      },
      {
        protocol: 'https',
        hostname: 'd29gv5mnjp8nf8.cloudfront.net',
        port: '',
        pathname: '/**',
      },
    ],
  },
  // Netlify already sends HSTS and nosniff; these close clickjacking and referrer leaks.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
    ];
  },
  staticPageGenerationTimeout: 120,
  compress: true,
  experimental: {
    optimizePackageImports: ['swiper', 'zustand', 'dompurify'],
  },
};

export default nextConfig;