/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Dev server only: any IPv4 address. A bare '*' is ignored by Next, and '*.*.*.*' would also let in websites such as a.b.example.com.
  allowedDevOrigins: Array.from({ length: 256 }, (_, n) => `*.*.*.${n}`),
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{ source: '/(.*)', headers: [
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' },
      { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(self)' },
    ] }];
  },
};
export default nextConfig;
