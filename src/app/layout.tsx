import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AdAll NetScanner",
  description: "Descobridor de dispositivos na rede local com Next.js e Electron",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt">
      <body className="min-h-screen antialiased selection:bg-sky-500/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
