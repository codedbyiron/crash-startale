import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

// Farcaster / Startale Mini App embed. Validate at
// https://app.startale.com/developers/embed
const miniappEmbed = {
  version: "1",
  imageUrl: `${appUrl}/preview.png`,
  button: {
    title: "Play Crash",
    action: {
      type: "launch_frame",
      name: "Crash",
      url: appUrl,
      splashImageUrl: `${appUrl}/splash.png`,
      splashBackgroundColor: "#0c0c0f",
    },
  },
};

export const metadata: Metadata = {
  title: "Crash",
  description: "Crash mini app on Soneium",
  other: {
    "fc:miniapp": JSON.stringify(miniappEmbed),
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
