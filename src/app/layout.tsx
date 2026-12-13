import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { SupabaseClientProvider } from '@/lib/data';
import { Toaster } from "@/components/ui/toaster";
import { AppShell } from "@/components/layout/app-shell";
import { ProfileProvider } from "@/hooks/use-profile";
import { CartProvider } from "@/hooks/use-cart";
import { TerminalProvider } from "@/hooks/use-terminal";
import { KeyboardCommands } from "@/components/shared/keyboard-commands";
import { CookieConsent } from "@/components/shared/cookie-consent";
import { ScrollReveal } from "@/components/shared/scroll-reveal";
import { PWAPrompt } from "@/components/shared/pwa-prompt";

// Body font (unchanged). Headings use Plus Jakarta Sans and tiny labels use
// JetBrains Mono — the same pairing verified on arcadefx.live (Inter +
// Plus Jakarta Sans). Fonts are self-hosted via next/font/local (variable
// woff2 files in ./fonts, sourced from Google Fonts) so production builds
// never fetch Google Fonts at build time — next/font/google caused a Vercel
// build failure (loader could not parse the fetched CSS). CSS variables,
// families and weights rendered are unchanged.
const inter = localFont({
  src: './fonts/inter-var.woff2',
  variable: '--font-inter',
  display: 'swap',
  weight: '100 900',
  style: 'normal',
});
const plusJakartaSans = localFont({
  src: './fonts/plus-jakarta-sans-var.woff2',
  variable: '--font-jakarta',
  display: 'swap',
  weight: '200 800',
  style: 'normal',
});
const jetBrainsMono = localFont({
  src: './fonts/jetbrains-mono-var.woff2',
  variable: '--font-jetbrains',
  display: 'swap',
  weight: '100 800',
  style: 'normal',
});

const businessStructuredData = {
  "@context": "https://schema.org",
  "@type": ["LocalBusiness", "AutomotiveBusiness"],
  "@id": "https://urbanautoexpress.com/#urban-auto-express",
  name: "Urban Auto Express",
  url: "https://urbanautoexpress.com/",
  sameAs: ["https://share.google/ZdWo21gYJtZTMMqSz"],
  telephone: "0789622622",
  description:
    "Urban Auto Express is a car wash and automotive care business in Nakuru, Kenya, with auto accessories and customer lounge services.",
  address: {
    "@type": "PostalAddress",
    addressLocality: "Nakuru",
    addressCountry: "KE",
  },
  areaServed: {
    "@type": "City",
    name: "Nakuru",
  },
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
      opens: "06:30",
      closes: "23:00",
    },
  ],
  knowsAbout: [
    "Car washing",
    "Automotive care",
    "Auto accessories",
    "Customer lounge services",
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL("https://urbanautoexpress.com"),
  applicationName: "Urban Auto Express",
  title: {
    default: "Urban Auto Express | Car Wash, Auto Accessories & Lounge in Nakuru",
    template: "%s | Urban Auto Express",
  },
  description:
    "Discover Urban Auto Express in Nakuru, Kenya. Explore professional car wash and vehicle detailing, quality auto accessories, and our customer lounge.",
  keywords: [
    "Urban Auto Express",
    "car wash Nakuru",
    "car detailing Nakuru",
    "auto accessories Nakuru",
    "car care Kenya",
    "vehicle detailing Kenya",
    "lounge Nakuru",
  ],
  category: "automotive",
  openGraph: {
    type: "website",
    url: "https://urbanautoexpress.com/",
    siteName: "Urban Auto Express",
    title: "Urban Auto Express | Car Wash, Auto Accessories & Lounge in Nakuru",
    description:
      "Professional vehicle care, auto accessories and a welcoming customer lounge in Nakuru, Kenya.",
    locale: "en_KE",
    images: [
      {
        url: "/assets/hero3.png",
        width: 1200,
        height: 630,
        alt: "Urban Auto Express vehicle detailing services in Nakuru",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Urban Auto Express | Nakuru, Kenya",
    description:
      "Vehicle detailing, auto accessories and customer lounge services in Nakuru, Kenya.",
    images: ["/assets/hero3.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: [{ url: '/assets/pwa.png', type: 'image/png' }],
    shortcut: '/assets/pwa.png',
    apple: [{ url: '/assets/pwa.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  themeColor: "#FF6A00",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${plusJakartaSans.variable} ${jetBrainsMono.variable} font-sans bg-background text-foreground antialiased`}>
        <script
          // Progressive enhancement gate for scroll-reveal styles: content is
          // only hidden pre-reveal when JS is active (see globals.css).
          dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(businessStructuredData).replace(/</g, "\\u003c"),
          }}
        />
        <SupabaseClientProvider>
          <ProfileProvider>
            <TerminalProvider>
              <CartProvider>
                <ScrollReveal />
                <AppShell>
                  {children}
                  <KeyboardCommands />
                </AppShell>
                <CookieConsent />
                <PWAPrompt />
                <Toaster />
              </CartProvider>
            </TerminalProvider>
          </ProfileProvider>
        </SupabaseClientProvider>
      </body>
    </html>
  );
}
