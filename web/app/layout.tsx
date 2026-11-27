import type { Metadata, Viewport } from "next";
import { Noto_Sans_Kannada, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const kannada = Noto_Sans_Kannada({ subsets: ["kannada"], weight: ["400", "600", "700"], variable: "--font-kannada", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Dr. Trimurthy Family Doctor", template: "%s · Family Doctor" },
  description: "Your family doctor, now on WhatsApp. Book online consultations with our panel of doctors.",
};

export const viewport: Viewport = { themeColor: "#0b7285", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${kannada.variable}`}>
      <body>{children}</body>
    </html>
  );
}
