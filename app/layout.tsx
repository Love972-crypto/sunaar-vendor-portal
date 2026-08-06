import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sunaar Bullion · Phone Vendor Portal",
  description: "Goldybike vendors ke liye secure phone BUY reporting portal.",
  applicationName: "Sunaar Bullion",
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    title: "Sunaar Bullion · Phone Vendor Portal",
    description: "Secure BUY reporting for Goldybike vendors.",
    images: ["/og.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Sunaar Bullion · Phone Vendor Portal",
    description: "Secure BUY reporting for Goldybike vendors.",
    images: ["/og.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Sunaar Bullion",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: "/sunaar-mark.svg",
    shortcut: "/sunaar-mark.svg",
    apple: "/sunaar-mark.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#f8f4ea",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="hi" dir="ltr">
      <body>{children}</body>
    </html>
  );
}
