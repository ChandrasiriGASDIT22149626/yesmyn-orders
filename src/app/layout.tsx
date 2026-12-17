import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast-provider";

export const metadata: Metadata = {
  title: "YESMYN | Order Management System",
  description:
    "Production clothing order management, multi-courier dispatch, payment tracking, and operations analytics platform for YESMYN.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#fafafa] font-sans text-zinc-950 antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
