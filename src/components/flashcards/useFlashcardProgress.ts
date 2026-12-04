"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ReviewScore } from "@/lib/flashcards/scheduler"
import {
  EMPTY_PROGRESS, localDay, mergeProgress, parseProgress, recordReview, storageKey, type ProgressStore,
} from "@/lib/flashcards/progressStore"
import { fetchRemote, logReview, pushCards, pushNewDays, type SyncStatus } from "@/lib/flashcards/progressSync"

function readLocal(key: string): ProgressStore {
  try {
    return parseProgress(window.localStorage.getItem(key))
  } catch {
    return EMPTY_PROGRESS
  }
}

function writeLocal(key: string, store: ProgressStore): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(store))
  } catch {
    // Storage full or blocked: progress still works for this visit.
  }
}

function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Blocked storage: nothing to remove.
  }
}

/**
 * Progress for one subject's deck: a browser copy per account (or one for signed-out study),
 * mirrored to the account when signed in (migration 48). Returns the store, rate() and the sync status.
 */
export function useFlashcardProgress(code: string, userId: string | null) {
  const [store, setStore] = useState<ProgressStore>(EMPTY_PROGRESS)
  const [sync, setSync] = useState<SyncStatus>(userId ? "syncing" : "off")
  const storeRef = useRef(store)
  const canSync = useRef(false)
  const key = storageKey(code, userId)

  useEffect(() => {
    let local = readLocal(key)
    if (userId) {
      // Study done signed out on this device joins the account the first time it signs in.
      const anonymousKey = storageKey(code)
      const anonymous = readLocal(anonymousKey)
      if (Object.keys(anonymous.cards).length) {
        local = mergeProgress(local, anonymous)
        writeLocal(key, local)
        removeLocal(anonymousKey)
      }
    }
    storeRef.current = local
    setStore(local)
    if (!userId) return
    let cancelled = false
    ;(async () => {
      const remote = await fetchRemote(code)
      if (cancelled) return
      if (!remote.store) {
        setSync(remote.status)
        return
      }
      const remoteStore = remote.store
      const merged = mergeProgress(storeRef.current, remoteStore)
      storeRef.current = merged
      setStore(merged)
      writeLocal(key, merged)
      // Send up this device's records that are newer than the account's.
      const newer = Object.fromEntries(Object.entries(merged.cards).filter(([id, p]) => {
        const r = remoteStore.cards[id]
        return !r || Date.parse(p.updatedAt) > Date.parse(r.updatedAt)
      }))
      const missingDays = Object.fromEntries(Object.entries(merged.days).filter(([day]) => !remoteStore.days[day]))
      let status = await pushCards(code, newer)
      if (status === "synced") status = await pushNewDays(code, missingDays)
      if (!cancelled) {
        canSync.current = status === "synced"
        setSync(status)
      }
    })().catch(() => {
      if (!cancelled) setSync("error")
    })
    return () => { cancelled = true; canSync.current = false }
  }, [code, key, userId])

  const rate = useCallback((cardId: string, score: ReviewScore) => {
    const now = new Date()
    const next = recordReview(storeRef.current, cardId, score, now)
    storeRef.current = next
    setStore(next)
    writeLocal(key, next)
    if (!canSync.current) return
    Promise.all([pushCards(code, { [cardId]: next.cards[cardId] }), logReview(code, localDay(now), score)])
      .then(results => {
        const status = results.find(s => s !== "synced") ?? "synced"
        if (status !== "synced") canSync.current = false
        setSync(status)
      })
      .catch(() => {
        canSync.current = false
        setSync("error")
      })
  }, [code, key])

  return { store, rate, sync }
}
