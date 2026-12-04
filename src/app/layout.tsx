import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "EVOLV — Create yourself. Become more.",
  description:
    "EVOLV is a gamified personal-growth app in development. Build a 3D avatar of yourself and evolve it through the real actions of your life. Join the waitlist.",
  applicationName: "EVOLV",
  openGraph: {
    title: "EVOLV — Create yourself. Become more.",
    description:
      "A gamified personal-growth app in development. Your real life levels up your 3D avatar.",
    type: "website",
    images: ["/avatar/hero-provisional.webp"],
  },
  robots: { index: false, follow: false }, // pre-launch preview: keep out of search engines
};

export const viewport: Viewport = {
  themeColor: "#0B0B0C",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>{children}</body>
    </html>
  );
}
