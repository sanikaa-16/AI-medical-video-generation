"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/generate", label: "New video" },
  { href: "/history", label: "History" },
];

export function AppHeader() {
  const pathname = usePathname();
  return (
    <header className="header">
      <div className="container">
        <Link href="/dashboard" className="brand">
          <span className="brand-mark" aria-hidden>✚</span>
          Clearlyy
        </Link>
        <nav className="nav" aria-label="Main">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
