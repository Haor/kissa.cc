import type { Metadata, Viewport } from "next";
import site from "@/content/site.json";
import "./globals.css";

export const metadata: Metadata = {
  title: site.meta.title,
  description: site.meta.description,
};

export const viewport: Viewport = {
  themeColor: "#e7e2d9",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
};

// Self-hosted subsets from scripts/gen-fonts.ts; @font-face lives in globals.css.
const FONTS = [
  "kissa-sans-400",
  "kissa-sans-500",
  "kissa-mono-400",
  "kissa-mono-500",
  "kissa-mincho-400",
  "kissa-mincho-500",
];

// Runs before first paint, so the folio layout applies without a flash of
// the no-script page list.
const JS_FLAG = "document.documentElement.classList.add('js')";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: JS_FLAG }} />
        {FONTS.map((f) => (
          <link key={f} rel="preload" href={`/fonts/${f}.woff2`} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
      </head>
      <body>{children}</body>
    </html>
  );
}
