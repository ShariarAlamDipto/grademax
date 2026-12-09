"use client"
import Link from "next/link"
import { useEffect, useState } from "react"
import NavAuthSection from "./NavAuthSection"
import ThemeToggle from "./ThemeToggle"
import CartLink from "./store/CartLink"
import PastPapersDropdown from "./PastPapersDropdown"
import { SOCIAL_PROFILES, SocialIcon } from "@/lib/social"

const discordProfile = SOCIAL_PROFILES.find(profile => profile.id === "discord")!

/** Height of the xs links row, border included; see --gm-nav-h in globals.css. */
const MOBILE_ROW_HEIGHT = 49

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    function handleResize() {
      if (window.innerWidth >= 1024) setMenuOpen(false)
    }
    let ticking = false
    function handleScroll() {
      if (!ticking) {
        ticking = true
        requestAnimationFrame(() => {
          setScrolled(window.scrollY > 8)
          ticking = false
        })
      }
    }
    window.addEventListener("resize", handleResize)
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => {
      window.removeEventListener("resize", handleResize)
      window.removeEventListener("scroll", handleScroll)
    }
  }, [])

  const pastPaperLinks = [
    { href: "/past-papers",           label: "Edexcel" },
    { href: "/past-papers/cambridge", label: "Cambridge" },
  ]

  // Links after the Past Papers dropdown (which is always first).
  const coreLinks = [
    { href: "/generate",      label: "Worksheets" },
    { href: "/test-builder",  label: "Test Builder" },
    { href: "/flashcards",    label: "Flashcards" },
    { href: "/store",         label: "Books" },
  ]

  const extraLinks = [
    { href: "/subjects",     label: "Subjects" },
    { href: "/lectures",     label: "Lectures" },
    { href: "/improvements", label: "Improvements" },
  ]

  const allLinks = [...coreLinks, ...extraLinks]

  const pillBase: React.CSSProperties = {
    listStyle: "none",
    margin: 0,
    padding: "0 0.3rem",
    background: "var(--gm-card-bg)",
    border: "1px solid var(--gm-border-2)",
    borderRadius: "99px",
    alignItems: "center",
    whiteSpace: "nowrap",
    gap: 0,
  }

  return (
    <nav
      aria-label="Main navigation"
      className="gm-nav"
      style={{ boxShadow: scrolled ? "0 2px 24px rgba(0,0,0,0.35)" : "none" }}
    >
      {/* ── Main bar ── */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "1fr auto 1fr",
        alignItems: "center",
        padding: "0 1.25rem",
        height: "68px",
      }}>

        {/* Left: logo */}
        <Link
          href="/"
          style={{
            color: "var(--gm-text)",
            fontWeight: 800,
            fontSize: "1.35rem",
            letterSpacing: "-0.04em",
            textDecoration: "none",
            lineHeight: 1,
            whiteSpace: "nowrap",
            justifySelf: "start",
          }}
        >
          Grade<span style={{ color: "var(--gm-amber)" }}>Max</span>
        </Link>

        {/* Center: pill — auto column, always between two equal 1fr columns */}
        <div>
          {/* Desktop (lg+): all links */}
          <ul className="hidden lg:flex" style={pillBase}>
            <li><PastPapersDropdown links={pastPaperLinks} padding="0.5rem 0.85rem" fontSize="0.875rem" /></li>
            {allLinks.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="gradient-hover-sea"
                  style={{ padding: "0.5rem 0.85rem", display: "block", borderRadius: "99px", fontSize: "0.875rem" }}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>

          {/* Tablet (sm–lg): core links only */}
          <ul className="hidden sm:flex lg:hidden" style={pillBase}>
            <li><PastPapersDropdown links={pastPaperLinks} padding="0.45rem 0.9rem" fontSize="0.83rem" /></li>
            {coreLinks.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="gradient-hover-sea"
                  style={{ padding: "0.45rem 0.9rem", display: "block", borderRadius: "99px", fontSize: "0.83rem" }}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Right: theme toggle + auth + hamburger */}
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: "0.4rem" }}>
          <CartLink />
          <ThemeToggle />
          <a
            href={discordProfile.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Join Discord (opens in a new tab)"
            title="Join Discord"
            className="gm-link inline-flex shrink-0 items-center gap-1.5 rounded-full p-2 text-xs whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gm-blue)]"
          >
            <SocialIcon id="discord" size={16} />
            <span className="hidden 2xl:inline">Join Discord</span>
          </a>
          <NavAuthSection />
          <button
            className="lg:hidden"
            style={{
              padding: "0.45rem",
              borderRadius: "0.5rem",
              border: "1px solid var(--gm-border-2)",
              color: "var(--gm-text)",
              background: "transparent",
              cursor: "pointer",
              flexShrink: 0,
              lineHeight: 0,
            }}
            onClick={() => setMenuOpen(v => !v)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* ── Mobile core-links row (only on xs, hidden sm+) ──
          Fixed at MOBILE_ROW_HEIGHT so the navbar's total height matches
          --gm-nav-h in globals.css. The pills are sized to fit all five on a
          360px+ phone (they used to push "Books" off-screen); narrower
          screens scroll the row instead of clipping it. */}
      <div
        className="flex sm:hidden"
        style={{
          borderTop: "1px solid var(--gm-border)",
          height: MOBILE_ROW_HEIGHT,
          padding: "0 0.375rem",
          alignItems: "center",
          justifyContent: "space-between",
          background: "var(--gm-nav-bg)",
          gap: "0.2rem",
          overflowX: "auto",
          scrollbarWidth: "none",
        }}
      >
        <button
          type="button"
          className="gradient-hover-sea"
          onClick={() => setMenuOpen(true)}
          aria-haspopup="true"
          style={{
            padding: "0.35rem 0.4rem",
            borderRadius: "99px",
            fontSize: "0.7rem",
            fontWeight: 500,
            whiteSpace: "nowrap",
            background: "var(--gm-card-bg)",
            border: "1px solid var(--gm-border-2)",
            color: "inherit",
            cursor: "pointer",
            flex: "1 0 auto",
            textAlign: "center",
          }}
        >
          Past Papers ▾
        </button>
        {coreLinks.map(({ href, label }) => (
          <Link
            key={href}
            href={href}
            className="gradient-hover-sea"
            style={{
              padding: "0.35rem 0.4rem",
              borderRadius: "99px",
              fontSize: "0.7rem",
              fontWeight: 500,
              whiteSpace: "nowrap",
              background: "var(--gm-card-bg)",
              border: "1px solid var(--gm-border-2)",
              textDecoration: "none",
              flex: "1 0 auto",
              textAlign: "center",
            }}
          >
            {label}
          </Link>
        ))}
      </div>

      {/* ── Drawer (mobile/tablet, hidden lg+) ── */}
      {menuOpen && (
        <div
          className="lg:hidden"
          style={{
            borderTop: "1px solid var(--gm-border)",
            background: "var(--gm-nav-bg)",
            padding: "0.75rem 1.25rem 1.25rem",
            // The menu lives inside the fixed navbar, which never scrolls —
            // without this, links below the fold (a phone in landscape) were
            // unreachable.
            maxHeight: "calc(100dvh - var(--gm-nav-h))",
            overflowY: "auto",
            overscrollBehavior: "contain",
          }}
        >
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "0.15rem" }}>
            <li
              style={{ padding: "0.6rem 0.75rem 0.2rem", fontSize: "0.75rem", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--gm-text-3, var(--gm-text-2))" }}
            >
              Past Papers
            </li>
            {pastPaperLinks.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className="gm-link"
                  style={{ display: "block", padding: "0.6rem 0.75rem 0.6rem 1.5rem", borderRadius: "0.5rem", fontSize: "0.9rem", fontWeight: 500, color: "var(--gm-text-2)", textDecoration: "none" }}
                >
                  {label}
                </Link>
              </li>
            ))}
            {allLinks.map(({ href, label }) => (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setMenuOpen(false)}
                  className="gm-link"
                  style={{
                    display: "block",
                    padding: "0.6rem 0.75rem",
                    borderRadius: "0.5rem",
                    fontSize: "0.9rem",
                    fontWeight: 500,
                    color: "var(--gm-text-2)",
                    textDecoration: "none",
                  }}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  )
}
