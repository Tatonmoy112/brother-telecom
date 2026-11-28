import type { Metadata } from "next";
import { DemoProvider } from "@/store/provider";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "./globals.css";
import "./workspace-density.css";
export const metadata: Metadata = {
  title: "Brother Telecom | Shop Management",
  description:
    "Manage Brother Telecom stock, purchases, supplier payments, sales and business reports.",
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
