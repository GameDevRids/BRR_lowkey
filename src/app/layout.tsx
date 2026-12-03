import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { CallProvider } from "@/components/call-provider";
import { DeviceClass } from "@/components/device-class";
import { Dock } from "@/components/dock";
import { Intro } from "@/components/intro";
import { ServiceWorkerRegister } from "@/components/sw-register";
import { testSignupUntil } from "@/lib/test-signup";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], weight: ["400", "600", "700"] });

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
  themeColor: "#07070b",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The keyboard shrinks the page instead of covering it, so the chat box stays visible.
  interactiveWidget: "resizes-content",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Every page renders per request, so each gets a fresh CSP nonce (see src/proxy.ts)
  // and nothing private is ever prerendered.
  await connection();
  const introSeen = (await cookies()).has("lk-intro");
  return (
    <html lang="en" className={`${inter.variable} antialiased`}>
      <body>
        {/* The logo intro, once per browser session (Intro sets the cookie). */}
        {introSeen ? null : <Intro />}
        <CallProvider>
          <div className="app-frame">
            {/* The page the dock's tab swipe moves. pan-y keeps vertical scrolling and pinch zoom native. */}
            <div id="tab-page" className="flex flex-1 flex-col [touch-action:pan-y_pinch-zoom]">
              {children}
            </div>
            {/* In the layout, not each page, so it stays mounted and its pill can slide between tabs. */}
            <Dock />
          </div>
        </CallProvider>
        <ServiceWorkerRegister />
        <DeviceClass />
      </body>
    </html>
  );
}
