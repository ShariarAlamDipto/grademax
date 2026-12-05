"use client"
import { useEffect, useRef, useState } from "react"

function format(ms: number) {
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

export default function CircularTimer() {
  const [targetMin, setTargetMin] = useState(90)   // default 90 minutes
  const [running, setRunning] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const raf = useRef<number | null>(null)
  const startedAt = useRef<number | null>(null)

  const radius = 70
  const circumference = 2 * Math.PI * radius
  const targetMs = Math.max(1, targetMin) * 60_000
  const progress = Math.min(1, elapsed / targetMs)
  const dash = `${circumference * progress} ${circumference}`

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current) }, [])

  const lastTickRef = useRef(0)
  function tick(t: number) {
    if (startedAt.current == null) startedAt.current = t
    // Update state at ~4fps — text only needs seconds-level precision
    if (t - lastTickRef.current >= 250) {
      lastTickRef.current = t
      setElapsed(t - (startedAt.current as number))
    }
    raf.current = requestAnimationFrame(tick)
  }

  function start() {
    if (running) return
    setElapsed(0)
    startedAt.current = null
    setRunning(true)
    raf.current = requestAnimationFrame(tick)
  }

  function stop() {
    if (raf.current) cancelAnimationFrame(raf.current)
    raf.current = null
    setRunning(false)
  }

  return (
    <section className="db-panel db-timer">
      <h2>Exam Timer</h2>

      <svg width="180" height="180" className="db-timer-ring" role="img" aria-label={`Elapsed ${format(elapsed)} of ${targetMin} minutes`}>
        <g transform="translate(90,90)">
          {/* track */}
          <circle r={radius} fill="none" stroke="var(--gm-border-2)" strokeWidth="10" />
          {/* progress ring */}
          <circle
            r={radius}
            fill="none"
            stroke="rgb(16,185,129)" /* emerald-500 */
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={dash}
            transform="rotate(-90)"
          />
          {/* time text */}
          <text
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="24"
            fill="var(--gm-text)" fontWeight="700"
          >
            {format(elapsed)}
          </text>
        </g>
      </svg>

      <div className="db-timer-target">
        <label htmlFor="db-timer-target">Target (min):</label>
        <input
          id="db-timer-target"
          type="number"
          value={targetMin}
          onChange={(e) => setTargetMin(Math.max(1, Number(e.target.value)))}
          className="db-timer-input"
        />
      </div>

      <div className="flex gap-2">
        {!running ? (
          <button onClick={start} className="db-btn db-btn-gold">Start</button>
        ) : (
          <button onClick={stop} className="db-btn">Stop</button>
        )}
      </div>
    </section>
  )
}
