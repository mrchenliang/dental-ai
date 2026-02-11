/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'replicate.delivery' },
      { protocol: 'https', hostname: 'www.chenliang.ca' },
    ],
  },
  // Vercel serverless function timeout (Pro plan: 60s, Hobby: 10s)
  serverExternalPackages: ['sharp'],
}

module.exports = nextConfig
