/** @type {import('next').NextConfig} */
const nextConfig = {
  // FilesFi is fully client-side, so it's exported as static files to `out/`.
  output: "export",
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
};

module.exports = nextConfig;
