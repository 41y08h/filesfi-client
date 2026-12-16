/** @type {import('next').NextConfig} */
const nextConfig = {
  // FilesFi is fully client-side, so it's exported as static files to `out/`.
  output: "export",
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: ['192.168.1.8'],
};

module.exports = nextConfig;
