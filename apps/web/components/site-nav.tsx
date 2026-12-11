"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: [string, string][] = [["/recipes", "Recipes"], ["/proof", "Proof"], ["/attacks", "Attack lab"], ["/replay", "Replay"], ["/health", "Health"]];
export function SiteNav() {
  const p = usePathname();
  if (p === "/") return null; // the landing page has its own nav
  return (
    <nav className="site-nav">
      <Link href="/" className="logo"><i>1</i>once</Link>
      <span className="sp" />
      {LINKS.map(([h, t]) => <Link key={h} href={h} className={`l ${p.startsWith(h) ? "on" : ""}`}>{t}</Link>)}
      <Link href="/demo" className="pill">Dashboard</Link>
    </nav>
  );
}
