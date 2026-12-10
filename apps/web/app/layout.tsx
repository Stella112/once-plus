export const metadata = { title: "ONCE", description: "One claim. Right recipient. One settlement." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}
