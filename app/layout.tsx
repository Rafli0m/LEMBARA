import { connection } from 'next/server'
import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Lembara • Perpustakaan Pribadi Offline',
  description: 'Baca dan simpan koleksi buku PDF & EPUB langsung di browser secara offline sebagai PWA.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'Lembara',
    statusBarStyle: 'default',
  },
  icons: {
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

export const viewport: Viewport = {
  themeColor: '#184c3b',
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection()
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  )
}
