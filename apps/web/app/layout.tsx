import "./globals.css";
import { SiteNav } from "@/components/site-nav";
export const metadata = { title: "ONCE", description: "Pay right. Pay once. One claim, right recipient, one settlement.", manifest: "/manifest.webmanifest", icons: { icon: "/icon.svg" } };
export const viewport = { themeColor: "#fbfaf7" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body><SiteNav />{children}</body></html>);
}
