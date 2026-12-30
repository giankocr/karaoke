import type { NextConfig } from 'next'

const config: NextConfig = {
  output: 'export', // sitio estático para GitHub Pages
  trailingSlash: true,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  turbopack: { root: import.meta.dirname },
}

export default config
