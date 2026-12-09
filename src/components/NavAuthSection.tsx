"use client"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useAuth } from "@/context/AuthContext"

export default function NavAuthSection() {
  const { user, displayName, avatarUrl, loading, isTeacher, isAdmin, signOut } = useAuth()
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const initials = displayName
    ? displayName.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    : "?"

  if (loading) return <div style={{ width: "80px", height: "34px" }} />

  if (!user) {
    return (
      <Link
        href="/login"
        className="rounded-lg bg-gray-900 text-white hover:bg-gray-800 dark:bg-white dark:text-black dark:hover:bg-gray-100 px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors"
      >
        Sign In
      </Link>
    )
  }

  // Referral rewards are for students only.
  const showRefer = !isTeacher && !isAdmin

  return (
    <div className="flex items-center gap-1.5">
      {/* End of the nav: Refer & Earn (left), Dashboard (right). Icons from xl, labels from 2xl; smaller screens use the account menu. */}
      {showRefer && (
        <Link href="/referrals" aria-label="Refer & Earn" title="Refer & Earn" className={`${NAV_BTN} border-amber-400/60 text-amber-700 dark:text-amber-300 hover:bg-amber-400/10`}>
          <GiftIcon />
          <span className="hidden 2xl:inline">Refer &amp; Earn</span>
        </Link>
      )}
      <Link href="/dashboard" aria-label="Dashboard" title="Dashboard" className={`${NAV_BTN} border-gray-200 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5`}>
        <DashboardIcon />
        <span className="hidden 2xl:inline">Dashboard</span>
      </Link>
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setDropdownOpen((v) => !v)}
        aria-label="Account menu"
        aria-expanded={dropdownOpen}
        className="flex items-center gap-1 rounded-full border border-gray-200 dark:border-white/10 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 pl-1 pr-2 py-1 transition-colors"
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={displayName}
            className="w-7 h-7 rounded-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="w-7 h-7 rounded-full bg-black/10 dark:bg-white/20 flex items-center justify-center text-xs font-semibold">
            {initials}
          </div>
        )}
        <svg className="w-3.5 h-3.5 text-gray-400 dark:text-white/60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {dropdownOpen && (
        <div className="absolute right-0 mt-2 w-56 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-gray-900 shadow-xl py-2 z-50">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-white/10">
            <p className="text-sm font-semibold truncate">{displayName}</p>
            <p className="text-xs truncate text-gray-500 dark:text-white/50">{user.email}</p>
          </div>
          <Link
            href="/dashboard"
            onClick={() => setDropdownOpen(false)}
            className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
          >
            <DashboardIcon className="w-4 h-4 text-gray-400 dark:text-white/60" />
            Dashboard
          </Link>
          {showRefer && (
            <Link
              href="/referrals"
              onClick={() => setDropdownOpen(false)}
              className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
            >
              <GiftIcon className="w-4 h-4 text-gray-400 dark:text-white/60" />
              Refer &amp; Earn
            </Link>
          )}
          {isTeacher && (
            <Link
              href="/dashboard/teacher"
              onClick={() => setDropdownOpen(false)}
              className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
            >
              <svg className="w-4 h-4 text-gray-400 dark:text-white/60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
              Teacher Panel
            </Link>
          )}
          {isAdmin && (
            <Link
              href="/admin"
              onClick={() => setDropdownOpen(false)}
              className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
            >
              <svg className="w-4 h-4 text-gray-400 dark:text-white/60" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              Admin Panel
            </Link>
          )}
          <div className="border-t border-gray-200 dark:border-white/10 mt-1 pt-1">
            <button
              onClick={() => { setDropdownOpen(false); signOut() }}
              className="flex items-center gap-3 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/5 transition-colors w-full"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              Sign Out
            </button>
          </div>
        </div>
      )}
    </div>
    </div>
  )
}

// Compact nav button; shown from xl (1280px); below that the account menu holds the same links.
const NAV_BTN = "hidden xl:inline-flex items-center gap-1.5 rounded-full border px-2 2xl:px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors"

function GiftIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
    </svg>
  )
}

function DashboardIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 5a1 1 0 011-1h5a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm9 0a1 1 0 011-1h5a1 1 0 011 1v3a1 1 0 01-1 1h-5a1 1 0 01-1-1V5zM4 16a1 1 0 011-1h5a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3zm9-4a1 1 0 011-1h5a1 1 0 011 1v7a1 1 0 01-1 1h-5a1 1 0 01-1-1v-7z" />
    </svg>
  )
}
