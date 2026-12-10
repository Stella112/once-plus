import "./globals.css";
export const metadata = { title: "ONCE", description: "Pay right. Pay once. One claim, right recipient, one settlement.", manifest: "/manifest.webmanifest", icons: { icon: "/icon.svg" } };
export const viewport = { themeColor: "#0b1220" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
