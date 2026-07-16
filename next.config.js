/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false, // required for @hello-pangea/dnd
  // Let Node.js load franc and its ESM dependencies directly instead of
  // bundling them through webpack (franc is ESM-only; Node 22 handles it natively)
  experimental: {
    serverComponentsExternalPackages: ['franc', 'trigram-utils', 'collapse-white-space', 'n-gram'],
    instrumentationHook: true,   // enables instrumentation.ts server-startup hook
  },
}
module.exports = nextConfig
