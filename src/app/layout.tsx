import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast-provider";
import { ChristmasThemeProvider } from "@/components/theme/christmas-provider";
import { SnowfallOverlay } from "@/components/theme/snowfall-overlay";

export const metadata: Metadata = {
  title: "YESMYN | Order Management System",
  description:
    "Production clothing order management, multi-courier dispatch, payment tracking, and operations analytics platform for YESMYN.",
};

const CHRISTMAS_INIT_SCRIPT = `(function(){try{var o=localStorage.getItem('yesmyn_christmas_override');var s=localStorage.getItem('yesmyn_snowfall_enabled');var m=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',month:'2-digit'}).format(new Date());var auto=m==='12';var on=o==='on'?true:o==='off'?false:auto;var snow=on&&(s!=='false');document.documentElement.dataset.christmas=on?'on':'off';document.documentElement.dataset.snowfall=snow?'on':'off';}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CHRISTMAS_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-[#fafafa] font-sans text-zinc-950 antialiased">
        <ChristmasThemeProvider>
          <SnowfallOverlay />
          <ToastProvider>{children}</ToastProvider>
        </ChristmasThemeProvider>
      </body>
    </html>
  );
}
