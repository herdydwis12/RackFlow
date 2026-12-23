import type { NextConfig } from 'next';

const isCloudflareExport = process.env.CLOUDFLARE_EXPORT === '1';

const nextConfig: NextConfig = isCloudflareExport
  ? {
      output: 'export',
      images: {
        unoptimized: true,
      },
    }
  : {
      cacheComponents: true,
      partialPrefetching: true,
    };

export default nextConfig;
