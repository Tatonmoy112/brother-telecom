import type { Metadata } from "next";
import { branding } from "@/lib/branding";
import { DemoProvider } from "@/store/provider";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "./globals.css";
import "./workspace-density.css";
export const metadata: Metadata = {
  title: `${branding.name} | Shop Management`,
  applicationName: branding.name,
  description:
    "Manage Brothers Telecom stock, purchases, supplier payments, sales and business reports.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <DemoProvider>{children}</DemoProvider>
      </body>
    </html>
  );
}
