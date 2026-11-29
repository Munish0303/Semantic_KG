"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Start here" },
  { href: "/ask", label: "Ask questions", n: 1 },
  { href: "/impact", label: "Change impact", n: 2 },
  { href: "/quality", label: "Data checks", n: 3 },
  { href: "/capability", label: "Which machine?", n: 4 },
  { href: "/ontology", label: "The dictionary" },
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">
          <span className="brand-mark" aria-hidden>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="5" r="2.4" />
              <circle cx="5" cy="18" r="2.4" />
              <circle cx="19" cy="18" r="2.4" />
              <path d="M10.8 7.1 6.2 15.9M13.2 7.1l4.6 8.8M7.4 18h9.2" />
            </svg>
          </span>
          <span>
            Plant Semantic Layer
            <small>Teaching AI what plant data means</small>
          </span>
        </Link>
        <nav className="nav">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={path === l.href ? "active" : ""}>
              {l.n && <span className="n">{l.n}</span>}
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
