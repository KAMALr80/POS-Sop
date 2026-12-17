import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Providers } from "@/components/providers";
import "./globals.css";

// Fonts come from the geist package (next/font/local): nothing is fetched from the internet.

export const metadata: Metadata = {
  title: { default: "Kirana POS", template: "%s · Kirana POS" },
  description: "Billing, stock, customers and reports for your shop",
  applicationName: "Kirana POS",
  // opened from the iPhone home screen it runs full screen, without Safari's bars
  appleWebApp: { capable: true, title: "Kirana POS", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

// Phones: the page reaches under the notch and home bar; the top and bottom bars pad themselves
// with the safe-area insets.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eff5f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1114" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
        <div id="print-area" />
      </body>
    </html>
  );
}
