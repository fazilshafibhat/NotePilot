// Plain JavaScript (not next.config.ts) so the config loads without the
// native SWC compiler, which Hostinger's shared servers cannot run.

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    agentFeedback: true,
  },
  // Hide the "N" dev-tools button (dev only). Compile and runtime errors
  // still show as an overlay.
  devIndicators: false,
  cacheComponents: true,
  // Forward /api/* to the Express server so the auth cookie and Google
  // sign-in redirect stay on this origin.
  async rewrites() {
    const apiUrl = process.env.API_URL ?? "http://localhost:8081";
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
  partialPrefetching: true,
};

export default nextConfig;
