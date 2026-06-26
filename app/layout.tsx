import type { Metadata } from "next";
import { Saira } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

const saira = Saira({
  variable: "--font-saira",
  subsets: ["latin"],
});

const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

// Farcaster / Startale Mini App embed. Validate at
// https://app.startale.com/developers/embed
const miniappEmbed = {
  version: "1",
  imageUrl: `${appUrl}/manifestimages/hero.webp`,
  button: {
    title: "Play Crash",
    action: {
      type: "launch_frame",
      name: "Crash",
      url: appUrl,
      splashImageUrl: `${appUrl}/manifestimages/splash.webp`,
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
    <html lang="en" className={`${saira.variable} h-full antialiased`}>
      <body className="h-full flex flex-col overflow-hidden">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
