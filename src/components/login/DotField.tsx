'use client'

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const SPACING = 11

// A repeatable pseudo-random number in 0–1 for a grid point, so the pattern
// is the same on every visit and doesn't shuffle when the window is resized.
function hash(x: number, y: number) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return n - Math.floor(n)
}

// Smooth noise: random values at whole numbers, eased in between.
function noise(x: number, y: number) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const top = hash(x0, y0) * (1 - u) + hash(x0 + 1, y0) * u
  const bottom = hash(x0, y0 + 1) * (1 - u) + hash(x0 + 1, y0 + 1) * u
  return top * (1 - v) + bottom * v
}

function draw(canvas: HTMLCanvasElement) {
  const { width, height } = canvas.getBoundingClientRect()
  const context = canvas.getContext('2d')
  if (!context || !width || !height) return
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  context.scale(scale, scale)
  context.fillStyle = '#fff'

  for (let row = 0; row * SPACING < height + SPACING; row++) {
    for (let col = 0; col * SPACING < width + SPACING; col++) {
      const x = col * SPACING
      const y = row * SPACING
      // 0 in the gaps, 1 in the middle of a drift.
      const density = Math.min(1, Math.max(0, (noise(x / 260 + 3, y / 230 + 8) - 0.3) / 0.35))
      if (hash(col + 40, row + 90) > 0.08 + density) continue
      // Tidy rows inside a drift, scattered at its edges.
      const scatter = SPACING * (1.5 - density)
      const dx = (hash(col, row + 500) - 0.5) * scatter
      const dy = (hash(col + 500, row) - 0.5) * scatter
      // Faint enough that white text over the dots stays readable.
      context.globalAlpha = 0.07 + density * 0.09
      context.beginPath()
      context.arc(x + dx, y + dy, 2.4 + density * 1.6, 0, Math.PI * 2)
      context.fill()
    }
  }
}

// Drifts of soft dots behind the sign-in page's brand panel. Decorative.
export function DotField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const observer = new ResizeObserver(() => draw(canvas))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  return <canvas ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 size-full', className)} />
}
