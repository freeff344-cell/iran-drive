import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { PWARegister } from "@/components/PWARegister";

export const metadata: Metadata = {
  title: "ایران درایو | IRAN DRIVE — Open World Driving",
  description:
    "بازی سه‌بعدی رانندگی جهان‌باز با ماشین‌های ایرانی و خارجی، نقشه بزرگ و چندنفره.",
  applicationName: "IRAN DRIVE",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "ایران درایو",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#05080d",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-[100dvh] bg-[#05080d] text-slate-100 antialiased">
        <PWARegister />
        {children}
      </body>
    </html>
  );
}
