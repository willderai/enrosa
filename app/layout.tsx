// Root layout for the dashboard: page metadata and global styles.

import type { Metadata } from "next";
import "./globals.css";
import { PRODUCT_NAME } from "@/src/shared/product";

/** Title and description for the browser tab and link previews. */
export const metadata: Metadata = {
  title: `${PRODUCT_NAME} — Your agent’s extra hands`,
  description: "Put your agent’s plans in motion. Delegate hiring, logistics, and events through browser workers, with every commitment in your control.",
};

/** Wraps every page in the html and body shell. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
