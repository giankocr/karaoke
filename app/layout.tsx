import '@fontsource-variable/bricolage-grotesque'
import './globals.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: 'Karaoke en fila',
  description: 'Pega el enlace de tu canción, pon tu nombre y espera tu turno.',
  robots: { index: false },
}
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1433c4' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="es"><body>{children}</body></html>
}
