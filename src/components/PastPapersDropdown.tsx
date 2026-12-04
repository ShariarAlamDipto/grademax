"use client"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

interface PastPapersDropdownProps {
  links: ReadonlyArray<{ href: string; label: string }>
  padding: string
  fontSize: string
}

/** "Past Papers" nav item that opens a menu of exam boards. */
export default function PastPapersDropdown({ links, padding, fontSize }: PastPapersDropdownProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  return (
    <div
      ref={ref}
      style={{ position: "relative" }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="gradient-hover-sea"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        style={{
          padding, fontSize, borderRadius: "99px", display: "block",
          background: "transparent", border: 0, color: "inherit", cursor: "pointer", fontFamily: "inherit",
        }}
      >
        Past Papers <span aria-hidden="true" style={{ fontSize: "0.7em" }}>▾</span>
      </button>
      {open && (
        <ul
          style={{
            position: "absolute", top: "100%", left: 0, minWidth: "10rem", margin: 0,
            padding: "0.3rem", listStyle: "none", zIndex: 60,
            background: "var(--gm-bg)", border: "1px solid var(--gm-border-2)",
            borderRadius: "0.75rem", boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
          }}
        >
          {links.map(({ href, label }) => (
            <li key={href}>
              <Link
                href={href}
                onClick={() => setOpen(false)}
                className="gradient-hover-sea"
                style={{ display: "block", padding: "0.5rem 0.85rem", borderRadius: "0.5rem", fontSize }}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
