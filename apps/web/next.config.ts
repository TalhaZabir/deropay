import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@deropay/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
