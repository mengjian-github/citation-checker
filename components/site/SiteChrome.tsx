"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { AccountArea } from "@/components/AccountArea";
import { SiteEvents } from "@/components/SiteEvents";

export type ChromeConfig = {
  brandName: string;
  brandLogo: string | null;
  nav: { label: string; href: string }[];
  footerGroups: { title: string; links: { label: string; href: string }[] }[];
  footerNote?: string | null;
};

export function SiteHeader({
  config,
  currentPath,
  path,
}: {
  config: ChromeConfig;
  currentPath?: string;
  path?: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const activePath = pathname ?? currentPath ?? path ?? "";
  const links = config.nav.filter((l) => l.href !== "/");
  return (
    <>
      <a href="#main" className="cc-skip">
        Skip to content
      </a>
      <header className="cc-header">
        <div className="cc-header-in">
          <Link href="/" className="cc-brand" aria-label={`${config.brandName} home`}>
            {config.brandLogo ? <img src={config.brandLogo} alt="" width={30} height={30} /> : null}
            <span>{config.brandName}</span>
          </Link>
          <nav className="cc-nav" aria-label="Main">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="cc-nav-link"
                aria-current={l.href === activePath ? "page" : undefined}
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="cc-header-actions">
            <AccountArea />
          </div>
          <button
            type="button"
            className="cc-menu-btn"
            aria-expanded={open}
            aria-controls="cc-mobile-nav"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
        {open ? (
          <nav id="cc-mobile-nav" className="cc-mobile-nav" aria-label="Main menu">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="cc-mobile-link" onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            ))}
            <div className="cc-mobile-account">
              <AccountArea layout="list" />
            </div>
          </nav>
        ) : null}
      </header>
      <SiteEvents />
    </>
  );
}

export function SiteFooter({ config }: { config: ChromeConfig }) {
  return (
    <footer className="cc-footer">
      <div className="cc-footer-in">
        <div className="cc-footer-brand">
          <Link href="/" className="cc-brand" aria-label={`${config.brandName} home`}>
            {config.brandLogo ? <img src={config.brandLogo} alt="" width={26} height={26} /> : null}
            <span>{config.brandName}</span>
          </Link>
        </div>
        {config.footerGroups.map((g) => (
          <nav key={g.title} className="cc-footer-group" aria-label={g.title}>
            <h2>{g.title}</h2>
            <ul>
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="cc-footer-small">
        <p>{config.footerNote}</p>
        <p>
          © {config.brandName} ·{" "}
          <a href="https://shipsite.ai" rel="noreferrer">
            Built with ShipSite
          </a>
        </p>
      </div>
    </footer>
  );
}
