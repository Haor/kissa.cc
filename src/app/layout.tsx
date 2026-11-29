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
const FONTS = [
  "kissa-type-400",
  "kissa-type-400-italic",
  "kissa-type-700",
  "kissa-display-400",
  "kissa-book-400",
  "kissa-book-500",
  "kissa-mincho-400",
  "kissa-marks-400",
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
