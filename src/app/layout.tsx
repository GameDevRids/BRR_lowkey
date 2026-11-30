import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import { connection } from "next/server";
import { CallProvider } from "@/components/call-provider";
import { ServiceWorkerRegister } from "@/components/sw-register";
import { testSignupUntil } from "@/lib/test-signup";
import "./globals.css";

const onest = Onest({ variable: "--font-onest", subsets: ["latin"], weight: ["400", "600", "700"] });

const base: Metadata = {
  title: "lowkey",
  description: "Dating for verified students of three colleges. 18+ only.",
  applicationName: "lowkey",
  appleWebApp: { capable: true, title: "lowkey", statusBarStyle: "black-translucent" },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  robots: { index: false, follow: false },
};

// While testing mode is on, anyone can join with any email, so don't promise college verification.
export async function generateMetadata(): Promise<Metadata> {
  return (await testSignupUntil()) ? { ...base, description: "Help test lowkey: create an account with any email. 18+ only." } : base;
}

export const viewport: Viewport = {
  themeColor: "#140b24",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Every page renders per request, so each gets a fresh CSP nonce (see src/proxy.ts)
  // and nothing private is ever prerendered.
  await connection();
  return (
    <html lang="en" className={`${onest.variable} antialiased`}>
      <body>
        <CallProvider>
          <div className="app-frame">{children}</div>
        </CallProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
