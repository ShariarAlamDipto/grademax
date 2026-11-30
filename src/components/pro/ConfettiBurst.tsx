"use client"
import { useEffect, useRef } from "react"

// A single burst of confetti fired up and out from a point (the popper),
// then falling with gravity and air drag. Skipped for reduced motion.
const COLORS = ["#C9A04A", "#E4C57E", "#F3E3B5", "#6EA8FE", "#E8826B"]
const COUNT = 120
const DURATION_MS = 3800
const GRAVITY = 0.22
const DRAG = 0.985

interface Piece {
  x: number; y: number; vx: number; vy: number
  w: number; h: number; rot: number; vr: number; tilt: number
  color: string; round: boolean
}

function burst(originX: number, originY: number): Piece[] {
  return Array.from({ length: COUNT }, () => {
    // Mostly upward, spread across about 150 degrees.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI * 0.85)
    const speed = 7 + Math.random() * 9
    return {
      x: originX, y: originY,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      w: 5 + Math.random() * 5, h: 3 + Math.random() * 3,
      rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.35,
      tilt: Math.random() * Math.PI * 2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      round: Math.random() < 0.25,
    }
  })
}

export default function ConfettiBurst({ originRef }: { originRef: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = window.innerWidth * dpr
    canvas.height = window.innerHeight * dpr
    canvas.style.width = `${window.innerWidth}px`
    canvas.style.height = `${window.innerHeight}px`
    ctx.scale(dpr, dpr)

    const box = originRef.current?.getBoundingClientRect()
    const ox = box ? box.left + box.width / 2 : window.innerWidth / 2
    const oy = box ? box.top + box.height / 3 : window.innerHeight / 2
    let pieces = burst(ox, oy)
    const start = performance.now()
    let frame = 0

    const tick = (now: number) => {
      const t = now - start
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
      // Fade out over the last 800 ms.
      ctx.globalAlpha = Math.max(0, Math.min(1, (DURATION_MS - t) / 800))
      pieces = pieces.map((p) => ({
        ...p,
        vx: p.vx * DRAG,
        vy: p.vy * DRAG + GRAVITY,
        x: p.x + p.vx,
        y: p.y + p.vy,
        rot: p.rot + p.vr,
        tilt: p.tilt + 0.12,
      }))
      for (const p of pieces) {
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        if (p.round) {
          ctx.beginPath()
          ctx.arc(0, 0, p.h * 0.7, 0, Math.PI * 2)
          ctx.fill()
        } else {
          // Scaling by cos(tilt) makes the strip look like it flips in the air.
          ctx.scale(1, Math.cos(p.tilt))
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
        }
        ctx.restore()
      }
      if (t < DURATION_MS) frame = requestAnimationFrame(tick)
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [originRef])

  return <canvas ref={ref} className="gm-proc-canvas" aria-hidden="true" />
}
