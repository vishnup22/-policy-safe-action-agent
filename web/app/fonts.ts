import localFont from "next/font/local";

export { GeistSans } from "geist/font/sans";

// Same file and variable as geist/font/mono, but not preloaded: the mono face only shows up
// below the fold, and preloading it delays the hero headline on slow connections.
export const GeistMono = localFont({
  src: "../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  preload: false,
  adjustFontFallback: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
});
