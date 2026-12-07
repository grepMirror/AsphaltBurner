import { useEffect, useRef } from 'react'
import { drawRunner } from '../lib/stickRunner'

/** Logical drawing size; the canvas scales to the device pixel ratio. */
const WIDTH = 320
const HEIGHT = 150
const CENTER = { x: WIDTH / 2, y: 80 }
/** Track outer and inner radii. The track is seen from a low angle, so it is a flat oval. */
const OUTER = { rx: 142, ry: 46 }
const INNER = { rx: 96, ry: 26 }
/** Radians per second the runner goes around the track, and strides per radian. */
const LAP_SPEED = 1.15
const STRIDE_PER_SECOND = 9
const STILL_ANGLE = Math.PI * 1.25

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function ellipse(ctx: CanvasRenderingContext2D, rx: number, ry: number) {
  ctx.ellipse(CENTER.x, CENTER.y, rx, ry, 0, 0, Math.PI * 2)
}

function drawTrack(ctx: CanvasRenderingContext2D) {
  // Infield.
  ctx.fillStyle = 'rgba(186,230,253,0.35)'
  ctx.beginPath()
  ellipse(ctx, INNER.rx, INNER.ry)
  ctx.fill()

  // Lanes: the ring between the outer and the inner edge.
  ctx.fillStyle = 'rgba(14,165,233,0.14)'
  ctx.beginPath()
  ellipse(ctx, OUTER.rx, OUTER.ry)
  ellipse(ctx, INNER.rx, INNER.ry)
  ctx.fill('evenodd')

  ctx.strokeStyle = 'rgba(14,165,233,0.4)'
  ctx.lineWidth = 1.4
  for (const mix of [0, 1 / 3, 2 / 3, 1]) {
    ctx.beginPath()
    ellipse(ctx, OUTER.rx + (INNER.rx - OUTER.rx) * mix, OUTER.ry + (INNER.ry - OUTER.ry) * mix)
    ctx.stroke()
  }

  // Start line across the lanes, at the bottom of the oval.
  ctx.strokeStyle = 'rgba(3,105,161,0.45)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(CENTER.x + 18, CENTER.y + INNER.ry)
  ctx.lineTo(CENTER.x + 18, CENTER.y + OUTER.ry)
  ctx.stroke()
}

function drawFrame(ctx: CanvasRenderingContext2D, seconds: number, still: boolean) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT)
  drawTrack(ctx)

  const angle = still ? STILL_ANGLE : seconds * LAP_SPEED
  const rx = (OUTER.rx + INNER.rx) / 2
  const ry = (OUTER.ry + INNER.ry) / 2
  const x = CENTER.x + rx * Math.cos(angle)
  const y = CENTER.y + ry * Math.sin(angle)
  // Far side of the oval is smaller; the near side is closer to the viewer.
  const depth = (Math.sin(angle) + 1) / 2
  const scale = 0.4 + 0.24 * depth
  // Running right on the far side, left on the near side; the figure turns at the two ends.
  const facing = clamp(-Math.sin(angle) * 3.5, -1, 1)

  ctx.fillStyle = 'rgba(3,105,161,0.14)'
  ctx.beginPath()
  ctx.ellipse(x, y + 1, 12 * scale * 1.6, 3 * scale * 1.6, 0, 0, Math.PI * 2)
  ctx.fill()
  drawRunner(ctx, x, y, scale, still ? 0.9 : seconds * STRIDE_PER_SECOND, { facing })
}

/** A stickman running laps on an oval track. Draws one still frame when the user asks for less motion. */
export function RunTrackLoader({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = WIDTH * ratio
    canvas.height = HEIGHT * ratio
    ctx.scale(ratio, ratio)

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      drawFrame(ctx, 0, true)
      return
    }

    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      drawFrame(ctx, (now - start) / 1000, false)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  return <canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }} className={`mx-auto block w-full max-w-[320px] ${className}`} />
}
