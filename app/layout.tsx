import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, Google_Sans, Inter, Outfit } from 'next/font/google'
import './globals.css'
import { TRPCProvider } from '@/lib/trpc/provider'
import { ThemeProvider } from '@/components/theme-provider'
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import { ClientRuntimeIslands } from '@/components/layout/client-runtime-islands'
import { MotionProvider } from '@/components/layout/motion-provider'

const inter = Inter({
  subsets: ['latin'],
  display: 'swap', // Optimize font loading
  preload: true,
  variable: '--font-inter',
})

const outfit = Outfit({
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  variable: '--font-outfit',
})

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ['latin'],
  display: 'swap',
  preload: true,
  variable: '--font-bricolage',
})

const googleSans = Google_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  preload: true,
  variable: '--font-google-sans',
})

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
}

export const metadata: Metadata = {
  title: {
    default: 'NIYAMO — Workforce, Attendance & Payroll',
    template: '%s | NIYAMO'
  },
  description: 'Multi-tenant biometric attendance, geofencing, shift rostering, and automated payroll platform',
  keywords: ['Next.js', 'Supabase', 'tRPC', 'React', 'Tailwind CSS', 'Attendance', 'Payroll', 'Biometrics', 'PWA', 'NIYAMO'],
  authors: [{ name: 'NIYAMO' }],
  creator: 'NIYAMO',
  manifest: '/api/manifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'NIYAMO',
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://niyamo.auravics.com',
    title: 'NIYAMO — Workforce, Attendance & Payroll',
    description: 'Multi-tenant biometric attendance, geofencing, shift rostering, and automated payroll platform',
    siteName: 'NIYAMO',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NIYAMO — Workforce, Attendance & Payroll',
    description: 'Multi-tenant biometric attendance, geofencing, shift rostering, and automated payroll platform',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
}

import Script from 'next/script'
import { Suspense } from 'react'

import { ToastProvider } from "@/components/auth/ui/Toast"
import { headers } from 'next/headers'

const DEFAULT_THEME = { primary: '#4f46e5', secondary: '#0f172a', logo: '/logo.png' }

function ThemeStyleTag({ theme }: { theme: typeof DEFAULT_THEME }) {
  return (
    <style
      dangerouslySetInnerHTML={{
        __html: `
          :root {
            --primary: ${theme.primary};
            --sidebar-primary: ${theme.primary};
            --ring: ${theme.primary}50;
          }
          .dark {
            --primary: ${theme.primary};
            --sidebar-primary: ${theme.primary};
            --ring: ${theme.primary}50;
          }
        `,
      }}
    />
  )
}

async function DynamicTenantTheme() {
  const headersList = await headers()
  const themeHeader = headersList.get('x-tenant-theme')
  let theme = DEFAULT_THEME
  if (themeHeader) {
    try {
      theme = JSON.parse(themeHeader)
    } catch {}
  }
  return <ThemeStyleTag theme={theme} />
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <Script
          id="pwa-standalone-check"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                var isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
                document.cookie = "pwa_standalone=" + isStandalone + "; path=/; max-age=31536000; SameSite=Lax";
              })();
            `,
          }}
        />
        {/* Prerender default theme styles, then stream dynamic tenant overrides without blocking App Shell */}
        <Suspense fallback={<ThemeStyleTag theme={DEFAULT_THEME} />}>
          <DynamicTenantTheme />
        </Suspense>
      </head>
      <body className={`${inter.variable} ${outfit.variable} ${bricolageGrotesque.variable} ${googleSans.variable} font-sans antialiased`} suppressHydrationWarning={true}>
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <TRPCProvider>
            <MotionProvider>
              <ToastProvider>
                {children}
              </ToastProvider>
            </MotionProvider>
            <SonnerToaster richColors position="top-center" />
            <ClientRuntimeIslands debug={process.env.NODE_ENV === 'development'} />
          </TRPCProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
