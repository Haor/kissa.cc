import type { Metadata, Viewport } from "next";
import site from "@/content/site.json";
import "./globals.css";

export const metadata: Metadata = {
  title: site.meta.title,
  description: site.meta.description,
};

export const viewport: Viewport = {
  themeColor: "#d7c7b0",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

// Self-hosted subsets from scripts/gen-fonts.ts; @font-face lives in globals.css.
const FONTS = ["kissa-type-400", "kissa-type-700", "kissa-mincho-400", "kissa-marks-400"];

// Runs before first paint, so the folio layout and loading veil apply without
// flashing the unstyled cover or no-script page list; a 2.8s safety timer lifts
// the veil if JS hydration ever fails on a broken network.
const JS_FLAG =
  "var d=document.documentElement;d.classList.add('js');window.__kissaBoot=performance.now();setTimeout(function(){if(!d.classList.contains('js-ready'))d.classList.add('js-ready');},2800);";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: JS_FLAG }} />
        {FONTS.map((f) => (
          <link key={f} rel="preload" href={`/fonts/${f}.woff2`} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
        <link rel="preload" href="/textures/canopy.png?v=2" as="image" type="image/png" />
      </head>
      <body>{children}</body>
    </html>
  );
}
